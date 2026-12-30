/**
 * Physical obstruction by specialist bodies (Phase 1C.1A.3, corrected in A.1).
 *
 * The Racer simulation has no hard unit-unit collision (soft separation and a
 * bounded overlap push only), so a larger radius alone cannot block. Blockers
 * therefore get:
 *
 * 1. An avoidance pre-pass (computeBlockerInfluence, before steering, reading
 *    only start-of-tick state): each Racer near an obstructing Blocker gets a
 *    radial push and a slide-around component (like tissue avoidance).
 * 2. Contact resolution (resolveContacts, after integration):
 *    a. The grid is rebuilt first, so every query sees post-integration
 *       positions (A1); queries are exact and uncapped (queryRadius).
 *    b. Every (body, unit) pair that overlaps gets its full overlap corrected,
 *       shared in inverse proportion to mass. Corrections are accumulated for
 *       all pairs, then applied together (Jacobi), so processing order cannot
 *       favour an ID or a team. Each unit's total correction is capped at its
 *       radius, then re-projected against tissue (and, for bodies, out of the
 *       egg keep-out ring); an invalid correction is discarded and counted.
 *    c. The grid is rebuilt again. With every body now FIXED, each Racer that
 *       still overlaps an obstructing body by more than contactSlack is
 *       resolved independently (so the order of Racers is irrelevant): it backs
 *       off along its own step (corrected position -> midpoint -> start of the
 *       tick), taking the first candidate clear of tissue and within
 *       contactSlack of every obstructing body; if none is valid it takes the
 *       full overlap as a push away from the bodies (capped at its radius,
 *       re-projected against tissue). If even that fails it keeps the best
 *       candidate and the step counts as unresolved (contactUnresolved,
 *       unresolvedTicks; provisional bound U3: resolved within 10 ticks).
 *    d. Anti-lockdown blocked episodes (see ROLES.antiLockdown).
 *
 * Coincident centres use a direction from the pair hash in Blue's frame, with
 * x negated when the unit it applies to is Red, so mirror partners move as
 * mirror images (x negated, y kept).
 *
 * Soft pairs (ordinary separation strength): a Racer squeezing through after
 * a pin (anti-lockdown), and friendly Racers when obstructsFriendly is false.
 * Everything here is skipped while roles.bodies === 0, so the all-Racer
 * simulation is unchanged. Nothing in the hot path allocates.
 */
import { isClear, TEAM_RED } from './arena';
import { queryRadius, rebuildGrid } from './grid';
import { openEpisode } from './emergency';
import { hash32 } from './hash';
import { resolveCollisions } from './integrate';
import { hashSigned } from './noise';
import { blockerRadius, obstructsAt, projectFromKeepOut } from './roles';
import { slideFlip } from './tangent';

export { obstructsAt };
import { NO_STEP, ORDER_HOLD, ROLE_BLOCKER, STATE_SWIMMING, type World } from './world';

const scratch = new Float64Array(2);
const keep = new Float64Array(2);
const dir = new Float64Array(2);

/** corrMark bits (scratch, cleared every pass). */
const MARK_TOUCHED = 1;
const MARK_HARD = 2;
const MARK_CHECK = 4;
const MARK_UNRESOLVED = 8;

/** obstructsAt for the step being simulated (world.tick, inside step()). */
export function obstructs(world: World, s: number, j: number): boolean {
  return obstructsAt(world, s, j, world.tick);
}

/** Displacement resistance of unit i in a contact. */
function mass(world: World, i: number): number {
  const cfg = world.config.roles;
  const holding = world.orders.order[i] === ORDER_HOLD;
  if (world.roles.body[i] === 1 || world.roles.role[i] === ROLE_BLOCKER) {
    return holding ? cfg.blocker.holdMass : cfg.blocker.mass;
  }
  return holding ? cfg.racerHoldMass : cfg.racerMass;
}

/**
 * Unit push direction on b away from a when their centres coincide, into dir.
 * Mirror-fair: the canonical vector from the pair hash is in Blue's frame and
 * its x is negated when the unit it is assigned to is Red. A unit coincident
 * with its own mirror partner (only possible on the mirror axis): Blue -x, Red +x.
 */
function coincidentPush(world: World, a: number, b: number): void {
  const pt = world.perTeam;
  const pa = a >= pt ? a - pt : a;
  const pb = b >= pt ? b - pt : b;
  if (pa === pb) {
    dir[0] = world.team[b] === TEAM_RED ? 1 : -1;
    dir[1] = 0;
    return;
  }
  const h = hash32(Math.min(pa, pb) * 65537 + Math.max(pa, pb));
  let vx = hashSigned(h);
  let vy = hashSigned(hash32(h));
  const l = Math.sqrt(vx * vx + vy * vy);
  if (l < 1e-12) {
    vx = 1;
    vy = 0;
  } else {
    vx /= l;
    vy /= l;
  }
  // v is the push on the unit with the larger pair index.
  const big = pb > pa ? b : a;
  if (world.team[big] === TEAM_RED) vx = -vx;
  if (big === b) {
    dir[0] = vx;
    dir[1] = vy;
  } else {
    dir[0] = -vx;
    dir[1] = -vy;
  }
}

/** Steering pre-pass: avoidance and slide-around for Racers near obstructing Blockers. */
export function computeBlockerInfluence(world: World): void {
  const r = world.roles;
  if (r.bodies === 0) return;
  const { posX, posY, headX, headY, alive, state } = world;
  const b = world.config.roles.blocker;
  const range = b.avoidRange * world.config.racerScale;
  const racerR = world.config.racer.radius;
  r.avoidX.fill(0);
  r.avoidY.fill(0);
  for (let s = 0; s < world.capacity; s++) {
    if (r.body[s] === 0 || alive[s] === 0 || state[s] !== STATE_SWIMMING) continue;
    const xs = posX[s];
    const ys = posY[s];
    const n = queryRadius(world, xs, ys, r.radius[s] + racerR + range, r.query);
    for (let k = 0; k < n; k++) {
      const j = r.query[k];
      if (j === s || r.body[j] === 1 || alive[j] === 0 || state[j] !== STATE_SWIMMING) continue;
      if (!obstructs(world, s, j)) continue;
      const dx = posX[j] - xs;
      const dy = posY[j] - ys;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < 1e-9) continue;
      const gap = d - r.radius[s] - r.radius[j];
      if (gap >= range) continue;
      const nx = dx / d;
      const ny = dy / d;
      const g = gap < 0 ? 1 : 1 - gap / range;
      const w = g * g * b.avoidStrength;
      r.avoidX[j] += nx * w;
      r.avoidY[j] += ny * w;
      // Slide around the Blocker on the side the swimmer is already heading
      // (mirror-invariant), only while it is heading towards it.
      if (headX[j] * -nx + headY[j] * -ny > -0.2) {
        let tx = -ny;
        let ty = nx;
        // Near-ties (|dot| < epsilon) take the team's canonical sense (tie2).
        if (slideFlip(tx * headX[j] + ty * headY[j], world.team[j])) {
          tx = -tx;
          ty = -ty;
        }
        r.avoidX[j] += tx * w * b.avoidTangent;
        r.avoidY[j] += ty * w * b.avoidTangent;
      }
    }
  }
}

/**
 * Largest overlap of Racer u, if it stood at (x, y), with any body that
 * obstructs it (bodies at their current positions). Fresh grid required.
 */
function maxOverlapAt(world: World, u: number, x: number, y: number, reach: number): number {
  const r = world.roles;
  const { posX, posY, alive, state } = world;
  const ru = r.radius[u];
  const n = queryRadius(world, x, y, ru + reach, r.query);
  let worst = -Infinity;
  for (let k = 0; k < n; k++) {
    const s = r.query[k];
    if (s === u || r.body[s] === 0 || alive[s] === 0 || state[s] !== STATE_SWIMMING) continue;
    if (!obstructs(world, s, u)) continue;
    const dx = x - posX[s];
    const dy = y - posY[s];
    const o = r.radius[s] + ru - Math.sqrt(dx * dx + dy * dy);
    if (o > worst) worst = o;
  }
  return worst;
}

/** Constraint pass after integration: mass-weighted contacts, squeeze back-off, episodes. */
/** resolveRacer outcomes. */
const RESOLVED_FREE = 0;
const RESOLVED_BACKOFF = 1;
const RESOLVED_SEPARATION = 2;
const UNRESOLVED = 3;
/** Overlap left by the last resolveRacer call (its best candidate). */
let resolvedOverlap = 0;

/**
 * Resolves one Racer against the FIXED obstructing bodies: back-off along its
 * own step (current -> midpoint -> start of tick), the first candidate clear of
 * tissue and within contactSlack of every obstructing body; else a full
 * separation push (bounded passes, total displacement from the best back-off
 * candidate capped at the Racer radius, tissue re-projected). If none is valid
 * the best (tissue-clear) candidate is kept: UNRESOLVED.
 */
function resolveRacer(world: World, u: number): number {
  const r = world.roles;
  const { posX, posY, prevX, prevY, alive, state } = world;
  const radius = r.radius;
  const rB = blockerRadius(world);
  const slack = world.config.roles.blocker.contactSlack;
  const iterations = world.config.sim.collisionIterations;
  const ru = radius[u];
  const x0 = posX[u];
  const y0 = posY[u];
  let best = maxOverlapAt(world, u, x0, y0, rB);
  resolvedOverlap = best;
  if (best <= slack) return RESOLVED_FREE;
  let bx = x0;
  let by = y0;
  for (let c = 0; c < 2; c++) {
    const f = c === 0 ? 0.5 : 1;
    const cx = x0 + (prevX[u] - x0) * f;
    const cy = y0 + (prevY[u] - y0) * f;
    if (!isClear(world.arena, cx, cy, ru)) continue;
    const o = maxOverlapAt(world, u, cx, cy, rB);
    if (o <= slack) {
      posX[u] = cx;
      posY[u] = cy;
      resolvedOverlap = o;
      return RESOLVED_BACKOFF;
    }
    if (o < best) {
      best = o;
      bx = cx;
      by = cy;
    }
  }
  // Separation: take every overlap in full, away from the (fixed) bodies,
  // starting from the best back-off candidate (a Racer wedged into a gap
  // narrower than itself must leave the way it came, not bounce between the
  // two sides), re-measured for a bounded number of passes.
  const ox = bx;
  const oy = by;
  let sx = ox;
  let sy = oy;
  for (let it = 0; it < iterations; it++) {
    let px = 0;
    let py = 0;
    const n = queryRadius(world, sx, sy, ru + rB, r.query);
    for (let k = 0; k < n; k++) {
      const s = r.query[k];
      if (s === u || r.body[s] === 0 || alive[s] === 0 || state[s] !== STATE_SWIMMING) continue;
      if (!obstructs(world, s, u)) continue;
      const dx = sx - posX[s];
      const dy = sy - posY[s];
      const d = Math.sqrt(dx * dx + dy * dy);
      const o = radius[s] + ru - d;
      if (o <= 0) continue;
      if (d < 1e-9) {
        coincidentPush(world, s, u);
        px += dir[0] * o;
        py += dir[1] * o;
      } else {
        px += (dx / d) * o;
        py += (dy / d) * o;
      }
    }
    let tx = sx + px - ox;
    let ty = sy + py - oy;
    const tl = Math.sqrt(tx * tx + ty * ty);
    if (tl > ru) {
      tx = (tx / tl) * ru;
      ty = (ty / tl) * ru;
    }
    const pl = Math.sqrt(px * px + py * py);
    if (pl <= 1e-12) break;
    if (
      !resolveCollisions(world.arena, ox + tx, oy + ty, ru, -px / pl, -py / pl, iterations, scratch)
    )
      break;
    sx = scratch[0];
    sy = scratch[1];
    const o = maxOverlapAt(world, u, sx, sy, rB);
    if (o <= slack) {
      posX[u] = sx;
      posY[u] = sy;
      resolvedOverlap = o;
      return RESOLVED_SEPARATION;
    }
    if (o < best) {
      best = o;
      bx = sx;
      by = sy;
    }
  }
  posX[u] = bx;
  posY[u] = by;
  resolvedOverlap = best;
  return UNRESOLVED;
}

/**
 * Safe conversion rollback (A.1.1): a morph that rolls back becomes a Racer
 * at the END of the step (after contacts), possibly still overlapping a body
 * it grew next to. It is resolved as a Racer at once, against the fixed
 * bodies, so the stored final geometry of this step is either within
 * contactSlack or counted unresolved (U3 then bounds it) - never an
 * unflagged overlap.
 */
export function resolveRolledBack(world: World, i: number): void {
  const r = world.roles;
  const st = resolveRacer(world, i);
  if (st === RESOLVED_BACKOFF) r.contactBackoffs++;
  else if (st === RESOLVED_SEPARATION) r.contactSeparations++;
  if (st === UNRESOLVED) {
    r.contactUnresolved++;
    r.unresolvedTicks[i] = 1;
    if (r.maxUnresolvedTicks < 1) r.maxUnresolvedTicks = 1;
    openEpisode(world, i);
  } else r.unresolvedTicks[i] = 0;
  if (resolvedOverlap > r.maxResidual) r.maxResidual = resolvedOverlap;
}

export function resolveContacts(world: World): void {
  const r = world.roles;
  if (r.bodies === 0) return;
  const { posX, posY, prevX, prevY, alive, state } = world;
  const { corrX, corrY, corrMark, touched, radius } = r;
  const softShare = world.config.racer.overlapPush * 0.5;
  const rB = blockerRadius(world);
  const racerR = world.config.racer.radius;
  const iterations = world.config.sim.collisionIterations;

  // (a) Post-integration grid (A1).
  rebuildGrid(world);

  // (b) Pairwise corrections, accumulated (Jacobi).
  let nt = 0;
  for (let s = 0; s < world.capacity; s++) {
    if (r.body[s] === 0 || alive[s] === 0 || state[s] !== STATE_SWIMMING) continue;
    const xs = posX[s];
    const ys = posY[s];
    const n = queryRadius(world, xs, ys, radius[s] + rB, r.query);
    for (let k = 0; k < n; k++) {
      const j = r.query[k];
      if (j === s || alive[j] === 0 || state[j] !== STATE_SWIMMING) continue;
      if (r.body[j] === 1 && j < s) continue; // each body-body pair once (higher ID)
      const sum = radius[s] + radius[j];
      const dx = posX[j] - xs;
      const dy = posY[j] - ys;
      const d2 = dx * dx + dy * dy;
      if (d2 >= sum * sum) continue;
      const d = Math.sqrt(d2);
      let ux: number;
      let uy: number;
      if (d < 1e-9) {
        coincidentPush(world, s, j);
        ux = dir[0];
        uy = dir[1];
      } else {
        ux = dx / d;
        uy = dy / d;
      }
      const overlap = sum - d;
      let fj: number;
      let fs: number;
      const hard = obstructs(world, s, j);
      if (hard) {
        const ms = mass(world, s);
        const mj = mass(world, j);
        fj = (overlap * ms) / (ms + mj);
        fs = overlap - fj;
      } else {
        fj = overlap * softShare;
        fs = overlap * softShare;
      }
      corrX[j] += ux * fj;
      corrY[j] += uy * fj;
      corrX[s] -= ux * fs;
      corrY[s] -= uy * fs;
      if (corrMark[j] === 0) touched[nt++] = j;
      corrMark[j] |= MARK_TOUCHED;
      if (corrMark[s] === 0) touched[nt++] = s;
      corrMark[s] |= MARK_TOUCHED;
      if (hard && r.body[j] === 0) corrMark[j] |= MARK_HARD;
    }
  }

  // Apply all corrections together: bounded, tissue re-projected, bodies kept out of the ring.
  for (let t = 0; t < nt; t++) {
    const u = touched[t];
    let cx = corrX[u];
    let cy = corrY[u];
    corrX[u] = 0;
    corrY[u] = 0;
    const cl = Math.sqrt(cx * cx + cy * cy);
    if (cl <= 0) continue;
    const cap = radius[u];
    if (cl > cap) {
      cx = (cx / cl) * cap;
      cy = (cy / cl) * cap;
    }
    const hx = cl > 1e-12 ? -cx / cl : world.headX[u];
    const hy = cl > 1e-12 ? -cy / cl : world.headY[u];
    if (
      !resolveCollisions(
        world.arena,
        posX[u] + cx,
        posY[u] + cy,
        radius[u],
        hx,
        hy,
        iterations,
        scratch,
      )
    ) {
      r.contactDiscarded++;
      continue;
    }
    if (r.body[u] === 1) {
      const moved = projectFromKeepOut(world, scratch[0], scratch[1], radius[u], keep);
      if (moved > 0) {
        if (moved > radius[u] || !isClear(world.arena, keep[0], keep[1], radius[u])) {
          r.contactDiscarded++;
          continue;
        }
        r.keepOutProjections++;
      }
      posX[u] = keep[0];
      posY[u] = keep[1];
    } else {
      posX[u] = scratch[0];
      posY[u] = scratch[1];
    }
  }

  // (c) Fresh grid, bodies now fixed: find every Racer still overlapping an obstructing body.
  rebuildGrid(world);
  let nc = 0;
  for (let s = 0; s < world.capacity; s++) {
    if (r.body[s] === 0 || alive[s] === 0 || state[s] !== STATE_SWIMMING) continue;
    const n = queryRadius(world, posX[s], posY[s], radius[s] + racerR, r.query);
    for (let k = 0; k < n; k++) {
      const j = r.query[k];
      if (r.body[j] === 1 || alive[j] === 0 || state[j] !== STATE_SWIMMING) continue;
      if ((corrMark[j] & MARK_CHECK) !== 0 || !obstructs(world, s, j)) continue;
      const dx = posX[j] - posX[s];
      const dy = posY[j] - posY[s];
      const lim = radius[s] + radius[j];
      if (dx * dx + dy * dy >= lim * lim) continue;
      corrMark[j] |= MARK_CHECK | MARK_HARD;
      touched[nc++] = j;
    }
  }
  // Each Racer is resolved against the FIXED bodies, independently (order-free).
  for (let t = 0; t < nc; t++) {
    const u = touched[t];
    const st = resolveRacer(world, u);
    if (st === RESOLVED_BACKOFF) r.contactBackoffs++;
    else if (st === RESOLVED_SEPARATION) r.contactSeparations++;
    else if (st === UNRESOLVED) {
      r.contactUnresolved++;
      corrMark[u] |= MARK_UNRESOLVED;
    }
    if (resolvedOverlap > r.maxResidual) r.maxResidual = resolvedOverlap;
  }

  // (d) Blocked episodes (anti-lockdown) and unresolved-run tracking, for every Racer.
  const al = world.config.roles.antiLockdown;
  const tickRate = world.config.sim.tickRate;
  const pinLimit = Math.max(1, Math.round(al.pinSeconds * tickRate));
  const need = al.pinMinProgress * al.pinSeconds;
  const avoid2 = al.avoidEpisodeThreshold * al.avoidEpisodeThreshold;
  const tick = world.tick;
  for (let u = 0; u < world.capacity; u++) {
    const mark = corrMark[u];
    corrMark[u] = 0;
    if (r.body[u] === 1 || alive[u] === 0 || state[u] !== STATE_SWIMMING) continue;
    if ((mark & MARK_UNRESOLVED) !== 0) {
      if (r.unresolvedTicks[u] < 255) r.unresolvedTicks[u]++;
      if (r.unresolvedTicks[u] > r.maxUnresolvedTicks) r.maxUnresolvedTicks = r.unresolvedTicks[u];
      // A.1.2: an unresolved hard step opens an enclosure episode (held or
      // not); it closes only on verified physical clearance (sim/emergency.ts).
      openEpisode(world, u);
    } else r.unresolvedTicks[u] = 0;
    if (world.orders.order[u] === ORDER_HOLD) {
      // Voluntary stop: never an anti-lockdown episode.
      r.epStart[u] = NO_STEP;
      r.blockedSince[u] = NO_STEP;
      continue;
    }
    const ax = r.avoidX[u];
    const ay = r.avoidY[u];
    const contacted = (mark & MARK_HARD) !== 0 || ax * ax + ay * ay > avoid2;
    if (r.epStart[u] === NO_STEP) {
      if (!contacted) continue;
      r.epStart[u] = tick;
      r.epLast[u] = tick;
      r.epProgress[u] = 0;
      if (r.blockedSince[u] === NO_STEP) r.blockedSince[u] = tick;
    } else if (contacted) r.epLast[u] = tick;
    // Net progress towards the unit's OWN seek target (steering's seek direction).
    r.epProgress[u] += (posX[u] - prevX[u]) * r.seekX[u] + (posY[u] - prevY[u]) * r.seekY[u];
    if (tick - r.epLast[u] > al.pinGraceTicks) {
      r.epStart[u] = NO_STEP;
      r.blockedSince[u] = NO_STEP;
      continue;
    }
    if (r.epProgress[u] >= need) {
      // Real progress: a new measurement window; no longer blocked.
      r.epStart[u] = tick;
      r.epProgress[u] = 0;
      r.blockedSince[u] = tick;
    } else if (tick - r.epStart[u] + 1 >= pinLimit) {
      // The window (soft for steps tick+1 ... tick+passTicks exactly, never
      // for this step) is written by updateEmergency at the end of this step,
      // unless an emergency grant replaces it (A.1.2; timing unchanged).
      if (r.normalDue[u] === 0) {
        r.normalDue[u] = 1;
        r.normalDueCount++;
      }
      r.epStart[u] = tick;
      r.epProgress[u] = 0;
    }
    const blocked = tick - r.blockedSince[u] + 1;
    if (blocked > r.maxBlockedTicks) r.maxBlockedTicks = blocked;
  }
}
