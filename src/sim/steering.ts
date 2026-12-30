/**
 * Pass 1 of the two-pass update: every unit decides where it wants to go,
 * reading ONLY the start-of-tick state, and writes desX/desY (unit vector),
 * desSpeed and an overlap push. No unit moves in this pass, so processing
 * order cannot favour lower IDs or either team.
 *
 * Desired direction = seek (lane waypoint slot) + wander (smooth seeded
 * lateral variation) + separation + obstacle avoidance + boundary avoidance.
 */
import { TEAM_RED } from './arena';
import { inEmergencyWindow } from './emergency';
import { hash32 } from './hash';
import { sampleSeparationNeighbors } from './neighbors';
import { hashSigned, valueNoise1D } from './noise';
import { inKeepOut, keepOutRadius, speedFactor } from './roles';
import { slideFlip } from './tangent';
import { ORDER_HOLD, ORDER_NONE, STATE_SWIMMING, type World } from './world';

/** Squared distance below which two units count as exactly overlapping. */
const COINCIDENT_D2 = 1e-6;

/**
 * Advances the unit's waypoint when it reaches its lane slot or passes the
 * waypoint's plane (prevents overshoot-and-circle-back). At most one advance
 * per tick; the final waypoint (the egg) never advances.
 */
function updateWaypoint(world: World, i: number): void {
  const lane = world.arena.lanes[world.team[i]][world.lane[i]];
  const w = world.waypoint[i];
  if (w >= lane.length - 1) return;
  const wp = lane[w];
  const off = world.laneOffset[i] * wp.halfWidth;
  const tx = wp.x - wp.dirY * off;
  const ty = wp.y + wp.dirX * off;
  const dx = world.posX[i] - tx;
  const dy = world.posY[i] - ty;
  const accept = world.config.racer.waypointAcceptRadius;
  const passedPlane = (world.posX[i] - wp.x) * wp.dirX + (world.posY[i] - wp.y) * wp.dirY > 0;
  if (dx * dx + dy * dy < accept * accept || passedPlane) world.waypoint[i] = w + 1;
}

export function computeSteering(world: World): void {
  const racer = world.config.racer;
  const arena = world.arena;
  const { posX, posY, headX, headY, desX, desY, desSpeed, pushX, pushY, state, alive } = world;
  const { nbIdx, nbD2, perTeam, speed, turnS } = world;
  const order = world.orders.order;
  const orders = world.config.orders;
  const tickRate = world.config.sim.tickRate;
  const sepR = racer.separationRadius;
  const bodyR = racer.radius;
  const touch = bodyR * 2;
  const avoidRange = racer.avoidRange;
  const margin = racer.boundaryMargin;
  const maxPush = bodyR;
  const wanderT = world.tick / racer.wanderPeriodTicks;
  const ox = arena.obstacleX;
  const oy = arena.obstacleY;
  const or = arena.obstacleR;
  // Specialist roles (Phase 1C.1A.3). Everything below guarded by `bodies`
  // is skipped in an all-Racer world, which therefore steers exactly as before.
  const roles = world.roles;
  const bodies = roles.bodies > 0;
  const holdCfg = world.config.roles.hold;
  const blockerCfg = world.config.roles.blocker;

  for (let i = 0; i < world.capacity; i++) {
    if (alive[i] === 0 || state[i] !== STATE_SWIMMING) {
      desX[i] = headX[i];
      desY[i] = headY[i];
      desSpeed[i] = 0;
      pushX[i] = 0;
      pushY[i] = 0;
      continue;
    }
    const x = posX[i];
    const y = posY[i];
    const isRed = world.team[i] === TEAM_RED;
    const isBody = bodies && roles.body[i] === 1;
    const unitR = isBody ? roles.radius[i] : bodyR;

    // --- Seek: the order's formation slot, otherwise the lane slot of the current waypoint.
    // Station-keeping (Hold anchor, or an autonomous specialist's station) replaces
    // lane following and wander; see the speed rule below.
    const ordered = order[i] !== ORDER_NONE;
    const holding = order[i] === ORDER_HOLD;
    const stationing = holding || (isBody && !ordered);
    let sx: number;
    let sy: number;
    if (isBody && !ordered && inKeepOut(world, roles.stationX[i], roles.stationY[i], unitR)) {
      // Autonomous specialists may never park inside the egg keep-out ring.
      let kx = roles.stationX[i] - arena.eggX;
      let ky = roles.stationY[i] - arena.eggY;
      const kl = Math.sqrt(kx * kx + ky * ky);
      if (kl < 1e-9) {
        kx = 0;
        ky = 1;
      } else {
        kx /= kl;
        ky /= kl;
      }
      const k = keepOutRadius(world) + unitR + 1;
      roles.stationX[i] = arena.eggX + kx * k;
      roles.stationY[i] = arena.eggY + ky * k;
    }
    if (isBody && !ordered) {
      sx = roles.stationX[i] - x;
      sy = roles.stationY[i] - y;
    } else if (ordered) {
      sx = world.orders.slotX[i] - x;
      sy = world.orders.slotY[i] - y;
    } else {
      updateWaypoint(world, i);
      const wp = arena.lanes[world.team[i]][world.lane[i]][world.waypoint[i]];
      const off = world.laneOffset[i] * wp.halfWidth;
      sx = wp.x - wp.dirY * off - x;
      sy = wp.y + wp.dirX * off - y;
    }
    let sl = Math.sqrt(sx * sx + sy * sy);
    const seekDist = sl;
    if (sl < 1e-9) {
      sx = headX[i];
      sy = headY[i];
      sl = 1;
    }
    sx /= sl;
    sy /= sl;
    if (bodies) {
      // Anti-lockdown measures progress towards each unit's own seek target.
      roles.seekX[i] = sx;
      roles.seekY[i] = sy;
    }

    // --- Wander: lateral offset from smooth noise (negated for Red so partners mirror).
    const wander = stationing
      ? 0
      : valueNoise1D(world.noiseKey[i], wanderT) * world.wanderAmp[i] * (isRed ? -1 : 1);
    let ax = sx - sy * wander;
    let ay = sy + sx * wander;

    // --- Separation (fair, capped sampling) and overlap push.
    let px = 0;
    let py = 0;
    // Specialist bodies take no part in sampled separation: sim/contacts.ts
    // resolves every pair involving them exactly.
    const m = isBody ? 0 : sampleSeparationNeighbors(world, i);
    world.stats.neighborsAccepted += m;
    let sepX = 0;
    let sepY = 0;
    for (let n = 0; n < m; n++) {
      const j = nbIdx[n];
      const d2 = nbD2[n];
      let ux: number;
      let uy: number;
      let d: number;
      if (d2 < COINCIDENT_D2) {
        // Identical positions: deterministic direction from the pair; the
        // lower ID takes +dir, the other -dir, so they separate oppositely.
        const pi = i >= perTeam ? i - perTeam : i;
        const pj = j >= perTeam ? j - perTeam : j;
        const h = hash32(Math.min(pi, pj) * 65537 + Math.max(pi, pj));
        ux = hashSigned(h);
        uy = hashSigned(hash32(h));
        const ul = Math.sqrt(ux * ux + uy * uy) || 1;
        const sign = i < j ? 1 : -1;
        ux = (ux / ul) * sign;
        uy = (uy / ul) * sign;
        d = 0;
      } else {
        d = Math.sqrt(d2);
        ux = (x - posX[j]) / d;
        uy = (y - posY[j]) / d;
      }
      const w = 1 - d / sepR;
      sepX += ux * w;
      sepY += uy * w;
      if (d < touch) {
        const depth = (touch - d) * 0.5 * racer.overlapPush;
        px += ux * depth;
        py += uy * depth;
      }
    }
    ax += sepX * racer.separationStrength;
    ay += sepY * racer.separationStrength;
    if (bodies) {
      // Blocker avoidance and slide-around (sim/contacts.ts pre-pass).
      ax += roles.avoidX[i];
      ay += roles.avoidY[i];
      if (isBody && inKeepOut(world, x, y, unitR)) {
        // Specialists are pushed out of the egg keep-out ring.
        const kx = x - arena.eggX;
        const ky = y - arena.eggY;
        const kl = Math.sqrt(kx * kx + ky * ky) || 1;
        ax += (kx / kl) * blockerCfg.keepOutStrength;
        ay += (ky / kl) * blockerCfg.keepOutStrength;
      }
    }

    // --- Obstacle avoidance: radial push plus a slide along the surface.
    for (let lobe = 0; lobe < arena.lobes.length; lobe++) {
      const b = arena.lobeBounds[lobe];
      const reach = avoidRange + unitR;
      if (x < b[0] - reach || x > b[2] + reach || y < b[1] - reach || y > b[3] + reach) continue;
      const [start, end] = arena.lobes[lobe];
      for (let k = start; k < end; k++) {
        const dx = x - ox[k];
        const dy = y - oy[k];
        const dist = Math.sqrt(dx * dx + dy * dy);
        const gap = dist - or[k] - unitR;
        if (gap >= avoidRange || dist < 1e-9) continue;
        const nx = dx / dist;
        const ny = dy / dist;
        const g = gap < 0 ? 1 : 1 - gap / avoidRange;
        const w = g * g * racer.avoidStrength;
        ax += nx * w;
        ay += ny * w;
        // Tangent on the side that agrees with the seek direction (mirror-invariant).
        if (sx * -nx + sy * -ny > -0.2) {
          let tx = -ny;
          let ty = nx;
          // Near-ties (|dot| < epsilon) take the team's canonical sense (tie2).
          if (slideFlip(tx * sx + ty * sy, world.team[i])) {
            tx = -tx;
            ty = -ty;
          }
          ax += tx * w * racer.avoidTangent;
          ay += ty * w * racer.avoidTangent;
        }
      }
    }

    // --- Boundary avoidance.
    const bs = racer.boundaryStrength;
    if (x < margin) ax += bs * (1 - x / margin) ** 2;
    if (x > arena.width - margin) ax -= bs * (1 - (arena.width - x) / margin) ** 2;
    if (y < margin) ay += bs * (1 - y / margin) ** 2;
    if (y > arena.height - margin) ay -= bs * (1 - (arena.height - y) / margin) ** 2;

    // --- Normalise; keep the current heading if the forces cancel out.
    const al = Math.sqrt(ax * ax + ay * ay);
    if (al < 1e-9) {
      ax = headX[i];
      ay = headY[i];
    } else {
      ax /= al;
      ay /= al;
    }
    desX[i] = ax;
    desY[i] = ay;
    const align = headX[i] * ax + headY[i] * ay;
    const f = racer.turnSpeedFactor;
    const maxV = bodies ? world.maxSpeed[i] * speedFactor(world, i) : world.maxSpeed[i];
    desSpeed[i] = maxV * (f + (1 - f) * (align > 0 ? align : 0));
    if (stationing) {
      // Bounded station-keeping: return to the anchor at a speed proportional
      // to the displacement, capped, and stop inside the deadband (no orbiting).
      const dead = holding ? holdCfg.deadband : blockerCfg.stationDeadband;
      // Scaled by how directly the unit faces its anchor: it brakes and turns
      // (heading turns at any speed) instead of looping away at full speed.
      const facing = headX[i] * sx + headY[i] * sy;
      // HD-R3 (A.1.2): during its own emergency window an enclosed held Racer
      // is not pulled back towards its anchor (no new force; the Hold order,
      // timer and cooldown are unchanged). Reads start-of-tick state only.
      const escaping = holding && !isBody && inEmergencyWindow(world, i, world.tick);
      const want =
        escaping || seekDist <= dead || facing <= 0
          ? 0
          : Math.min(holdCfg.maxCorrectionSpeed, holdCfg.gain * seekDist) * facing;
      const keepOut = isBody && inKeepOut(world, x, y, unitR);
      if (!keepOut && want < desSpeed[i]) desSpeed[i] = want;
    } else if (ordered) {
      // Anti-circling: slow down only if the slot lies inside the unit's
      // turning circle and well off its heading; pass-through keeps full speed.
      const omega = turnS[i] * tickRate;
      const v = speed[i];
      if (
        seekDist < (orders.turnCircleFactor * v) / omega &&
        headX[i] * sx + headY[i] * sy < orders.circleAngleCos
      ) {
        const limit = (omega * seekDist) / 2;
        if (limit < desSpeed[i]) desSpeed[i] = limit;
      }
    }

    // Bound the overlap push to one body radius per tick.
    const pl = Math.sqrt(px * px + py * py);
    if (pl > maxPush) {
      px = (px / pl) * maxPush;
      py = (py / pl) * maxPush;
    }
    pushX[i] = px;
    pushY[i] = py;
  }
}
