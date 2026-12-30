/**
 * Player Move orders (Phase 1C.1, Checkpoint A: direct movement).
 *
 * A Move command creates a GROUP with one destination. Each member gets its
 * own formation SLOT around the destination (hex lattice, nearest the centre
 * first, with hashed jitter so it looks organic). While ordered, a unit's seek
 * target is its slot instead of its lane waypoint; wander, separation,
 * obstacle and wall avoidance and every movement limit stay active (see
 * steering.ts). Direct movement has no path planning: a destination behind a
 * lobe relies on avoidance sliding and may end as STUCK (then the unit resumes
 * autonomy). Checkpoint B replaces this with graph routing.
 *
 * Outcomes (orders.outcomes): COMPLETED (reached the slot, or settled inside
 * the group's settle disc when the crowd stops further progress), SUPERSEDED (a later
 * command replaced it), CANCELLED (resume command), STUCK (no progress over
 * consecutive windows), TIMEOUT, INVALID (rejected IDs). Every outcome except
 * SUPERSEDED returns the unit to autonomy from where it is (resumeAutonomy).
 *
 * Everything here runs at command application or in the per-tick order pass,
 * deterministically, with preallocated storage only.
 */
import { LANE_COUNT } from '../config/arena';
import { isClear, segmentClearance, type Arena } from './arena';
import { hash32 } from './hash';
import { hashSigned } from './noise';
import { breakPendingPair, notePairHold } from './pairing';
import { blockerRadius, inKeepOut, keepOutRadius, setStation } from './roles';
import {
  ORDER_HOLD,
  ORDER_MOVE,
  ORDER_NONE,
  ORDER_RECOVER,
  REJECT_ALREADY,
  REJECT_COOLDOWN,
  REJECT_COUNT,
  REJECT_KEEPOUT,
  ROLE_BLOCKER,
  RIM_DIRECTIONS,
  OUTCOME_CANCELLED,
  OUTCOME_COMPLETED,
  OUTCOME_STUCK,
  OUTCOME_SUPERSEDED,
  OUTCOME_TIMEOUT,
  STATE_SWIMMING,
  type World,
} from './world';

/** projectDestination results. */
export const PROJECT_INVALID = 0;
export const PROJECT_OK = 1;
export const PROJECT_ADJUSTED = 2;

/** Hash salt for per-unit slot jitter. */
const SALT_SLOT = 0x2545f491;
/** Extra distance added when projecting out of tissue, so the point is strictly clear. */
const PROJECT_EPSILON = 0.5;

/** Clearance radius (body radius + slot clearance) required at destinations and slots. */
export function destinationClearance(world: World): number {
  return world.config.racer.radius + world.config.orders.slotClearance;
}

/**
 * Projects a requested destination into open water: clamps it inside the
 * walls, then moves it to the NEAREST clear point if it is inside tissue.
 * For a union of circles that point lies either on one expanded circle
 * (radial projection) or at a crease where two expanded circles intersect, so
 * every such candidate is tested and the nearest clear one wins (exact and
 * deterministic, unlike iterative push-out in deep overlaps). Writes the
 * result to out. Returns PROJECT_OK, PROJECT_ADJUSTED or PROJECT_INVALID.
 * Shared by the simulation and the order markers, so the marker always shows
 * where the units will actually go.
 */
export function projectDestination(
  arena: Arena,
  clearR: number,
  x: number,
  y: number,
  out: Float64Array,
): number {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return PROJECT_INVALID;
  let px = Math.min(Math.max(x, clearR), arena.width - clearR);
  let py = Math.min(Math.max(y, clearR), arena.height - clearR);
  let adjusted = px !== x || py !== y;
  if (!isClear(arena, px, py, clearR)) {
    const ox = arena.obstacleX;
    const oy = arena.obstacleY;
    const or = arena.obstacleR;
    let best = Infinity;
    let bx = px;
    let by = py;
    const consider = (qx: number, qy: number): void => {
      const d2 = (qx - px) * (qx - px) + (qy - py) * (qy - py);
      if (d2 < best && isClear(arena, qx, qy, clearR)) {
        best = d2;
        bx = qx;
        by = qy;
      }
    };
    for (let k = 0; k < ox.length; k++) {
      const dx = px - ox[k];
      const dy = py - oy[k];
      const d = Math.sqrt(dx * dx + dy * dy);
      const nx = d > 1e-9 ? dx / d : 0;
      const ny = d > 1e-9 ? dy / d : -1;
      const rk = or[k] + clearR + PROJECT_EPSILON;
      consider(ox[k] + nx * rk, oy[k] + ny * rk);
    }
    for (let a = 0; a < ox.length; a++) {
      for (let b = a + 1; b < ox.length; b++) {
        const ra = or[a] + clearR + PROJECT_EPSILON;
        const rb = or[b] + clearR + PROJECT_EPSILON;
        const ex = ox[b] - ox[a];
        const ey = oy[b] - oy[a];
        const d2 = ex * ex + ey * ey;
        const d = Math.sqrt(d2);
        if (d < 1e-9 || d > ra + rb || d < Math.abs(ra - rb)) continue;
        const along = (ra * ra - rb * rb + d2) / (2 * d);
        const h = Math.sqrt(Math.max(0, ra * ra - along * along)) + PROJECT_EPSILON;
        const ux = ex / d;
        const uy = ey / d;
        const mx = ox[a] + ux * along;
        const my = oy[a] + uy * along;
        consider(mx - uy * h, my + ux * h);
        consider(mx + uy * h, my - ux * h);
      }
    }
    if (best === Infinity) return PROJECT_INVALID;
    px = bx;
    py = by;
    adjusted = true;
  }
  out[0] = px;
  out[1] = py;
  return adjusted ? PROJECT_ADJUSTED : PROJECT_OK;
}

/** Removes unit i's order (no outcome, no resume). */
function detach(world: World, i: number): void {
  const o = world.orders;
  const g = o.group[i];
  if (g >= 0) {
    o.groupMembers[g]--;
    if (o.groupMembers[g] <= 0) {
      o.groupMembers[g] = 0;
      o.groupActive[g] = 0;
    }
  }
  if (o.order[i] === ORDER_MOVE) o.activeMoves[world.team[i]]--;
  if (o.order[i] === ORDER_HOLD) {
    // Any end of a Hold (expiry, Move, Resume) starts the cooldown, so a Hold
    // can never be chained or refreshed into a permanent wall.
    o.holding[world.team[i]]--;
    o.holdCooldownUntil[i] =
      world.tick + Math.round(world.config.roles.hold.cooldownSeconds * world.config.sim.tickRate);
    world.roles.version++;
  }
  // F1: a pairing belongs to the current Hold; every Hold end clears it.
  o.paired[i] = 0;
  o.order[i] = ORDER_NONE;
  o.group[i] = -1;
  o.active--;
  o.version++;
}

/**
 * Ends unit i's order with an outcome and returns it to autonomy. Internal
 * recovery moves are not player orders, so they do not count as outcomes.
 */
export function finishOrder(world: World, i: number, outcome: number): void {
  if (world.orders.order[i] === ORDER_MOVE) world.orders.outcomes[outcome]++;
  detach(world, i);
  resumeAutonomy(world, i);
}

/** Unit directions for rim points (every 45 degrees; constants, no trig). */
const RIM_DX = [1, 0.70710678, 0, -0.70710678, -1, -0.70710678, 0, 0.70710678];
const RIM_DY = [0, 0.70710678, 1, 0.70710678, 0, -0.70710678, -1, -0.70710678];

/**
 * Static recovery targets, clear of all tissue and the walls: points just
 * outside each obstacle circle (8 directions), plus one "crease mouth" per
 * crease between two circles: the first point outward along the crease
 * bisector that can see a lane waypoint. Built once per world (createMatch).
 */
export function buildRimPoints(world: World): void {
  const o = world.orders;
  const a = world.arena;
  const r = world.config.racer.radius;
  const off = r + world.config.orders.slotClearance + world.config.orders.resumeSightMargin;
  let n = 0;
  for (let k = 0; k < a.obstacleX.length; k++) {
    for (let d = 0; d < RIM_DIRECTIONS; d++) {
      const x = a.obstacleX[k] + RIM_DX[d] * (a.obstacleR[k] + off);
      const y = a.obstacleY[k] + RIM_DY[d] * (a.obstacleR[k] + off);
      if (!isClear(a, x, y, off)) continue;
      o.rimX[n] = x;
      o.rimY[n] = y;
      n++;
    }
  }
  for (let p = 0; p < a.obstacleX.length; p++) {
    for (let q = p + 1; q < a.obstacleX.length; q++) {
      const ra = a.obstacleR[p] + off + PROJECT_EPSILON;
      const rb = a.obstacleR[q] + off + PROJECT_EPSILON;
      const ex = a.obstacleX[q] - a.obstacleX[p];
      const ey = a.obstacleY[q] - a.obstacleY[p];
      const d2 = ex * ex + ey * ey;
      const d = Math.sqrt(d2);
      if (d < 1e-9 || d > ra + rb || d < Math.abs(ra - rb)) continue;
      const along = (ra * ra - rb * rb + d2) / (2 * d);
      const h = Math.sqrt(Math.max(0, ra * ra - along * along)) + PROJECT_EPSILON;
      const mx = a.obstacleX[p] + (ex / d) * along;
      const my = a.obstacleY[p] + (ey / d) * along;
      for (const sgn of [1, -1]) {
        // Walk out of the crease along its bisector (away from the pair's
        // centre line) to the first clear point that sees a lane waypoint.
        const bx = -(ey / d) * sgn;
        const by = (ex / d) * sgn;
        for (
          let t = h;
          t <= h + world.config.orders.creaseReach;
          t += world.config.orders.creaseStep
        ) {
          const x = mx + bx * t;
          const y = my + by * t;
          if (!isClear(a, x, y, off) || !seesWaypoint(world, x, y)) continue;
          o.rimX[n] = x;
          o.rimY[n] = y;
          n++;
          break;
        }
      }
    }
  }
  o.rimCount = n;
}

/** True if (x, y) has a clear line of sight to any waypoint of either team's lanes. */
function seesWaypoint(world: World, x: number, y: number): boolean {
  const a = world.arena;
  const sight = world.config.racer.radius + world.config.orders.resumeSightMargin;
  for (let team = 0; team < a.lanes.length; team++) {
    for (let lane = 0; lane < LANE_COUNT; lane++) {
      const wps = a.lanes[team][lane];
      for (let w = 0; w < wps.length; w++) {
        if (segmentClearance(a, x, y, wps[w].x, wps[w].y) >= sight) return true;
      }
    }
  }
  return false;
}

/** Points unit i at (x, y) with a fresh order state (shared by Move and recovery). */
function assignTarget(
  world: World,
  i: number,
  kind: number,
  group: number,
  x: number,
  y: number,
  settle: number,
): void {
  const o = world.orders;
  o.order[i] = kind;
  o.group[i] = group;
  o.slotX[i] = x;
  o.slotY[i] = y;
  let px = x - world.posX[i];
  let py = y - world.posY[i];
  const pl = Math.sqrt(px * px + py * py);
  if (pl > 1e-6) {
    px /= pl;
    py /= pl;
  } else {
    px = world.headX[i];
    py = world.headY[i];
  }
  o.planeX[i] = px;
  o.planeY[i] = py;
  o.settleR[i] = settle;
  o.orderTick[i] = world.tick;
  o.progressRef[i] = pl;
  o.stuckStrikes[i] = 0;
  o.active++;
  if (kind === ORDER_MOVE) o.activeMoves[world.team[i]]++;
}

/** Free group (lowest index), else the oldest group is recycled (its members keep their slots). */
function allocateGroup(world: World): number {
  const o = world.orders;
  let oldest = 0;
  for (let g = 0; g < o.groupActive.length; g++) {
    if (o.groupActive[g] === 0) return g;
    if (o.groupIssueTick[g] < o.groupIssueTick[oldest]) oldest = g;
  }
  for (let i = 0; i < world.capacity; i++) if (o.group[i] === oldest) o.group[i] = -1;
  o.groupActive[oldest] = 0;
  o.groupMembers[oldest] = 0;
  return oldest;
}

const projected = new Float64Array(2);

/**
 * Applies a Move to the n validated, ascending, unique unit IDs in ids.
 * Returns false (nothing changes) if the destination is not usable.
 */
export function applyMove(
  world: World,
  ids: Int32Array,
  n: number,
  team: number,
  seq: number,
  x: number,
  y: number,
): boolean {
  const o = world.orders;
  const cfg = world.config.orders;
  const clearR = destinationClearance(world);
  if (projectDestination(world.arena, clearR, x, y, projected) === PROJECT_INVALID) return false;
  const dx0 = projected[0];
  const dy0 = projected[1];

  // A later command supersedes earlier orders for these units.
  for (let k = 0; k < n; k++) {
    const i = ids[k];
    if (o.order[i] === ORDER_MOVE) {
      o.outcomes[OUTCOME_SUPERSEDED]++;
      detach(world, i);
    } else if (o.order[i] === ORDER_RECOVER || o.order[i] === ORDER_HOLD) detach(world, i);
  }
  // Groups containing specialist bodies space their slots for the larger body.
  let hasBody = false;
  for (let k = 0; k < n && !hasBody; k++) hasBody = world.roles.body[ids[k]] === 1;

  const g = allocateGroup(world);
  o.groupActive[g] = 1;
  o.groupTeam[g] = team;
  o.groupX[g] = dx0;
  o.groupY[g] = dy0;
  o.groupMembers[g] = n;
  o.groupIssueTick[g] = world.tick;
  o.groupSeq[g] = seq;

  // Approach axis: from the members' centroid to the destination.
  const { posX, posY } = world;
  let cx = 0;
  let cy = 0;
  for (let k = 0; k < n; k++) {
    cx += posX[ids[k]];
    cy += posY[ids[k]];
  }
  cx /= n;
  cy /= n;
  let ax = dx0 - cx;
  let ay = dy0 - cy;
  const al = Math.sqrt(ax * ax + ay * ay);
  if (al > 1e-6) {
    ax /= al;
    ay /= al;
  } else {
    ax = 0;
    ay = -1;
  }
  const lx = -ay;
  const ly = ax;

  // Pair members and slots by lateral order (across the approach axis), so
  // left-hand units take left-hand slots and paths rarely cross.
  const memberOrder = o.scratchIds;
  const memberKey = o.scratchKey;
  const slotOrder = o.scratchSlot;
  const slotKey = o.scratchSlotKey;
  const tx = o.slotTableX;
  const ty = o.slotTableY;
  for (let k = 0; k < n; k++) {
    const i = ids[k];
    memberOrder[k] = k;
    memberKey[k] = (posX[i] - cx) * lx + (posY[i] - cy) * ly;
    slotOrder[k] = k;
    slotKey[k] = tx[k] * lx + ty[k] * ly;
  }
  memberOrder.subarray(0, n).sort((a, b) => memberKey[a] - memberKey[b] || a - b);
  slotOrder.subarray(0, n).sort((a, b) => slotKey[a] - slotKey[b] || a - b);

  const spacing =
    cfg.formationSpacing *
    world.config.racerScale *
    (hasBody ? world.config.roles.blocker.radiusScale : 1);
  const rowH = Math.sqrt(3) / 2;
  const groupRadius = spacing * Math.sqrt((n * rowH) / Math.PI);
  const settle = Math.max(cfg.settleTolerances * cfg.arriveTolerance, groupRadius);
  const arena = world.arena;
  for (let k = 0; k < n; k++) {
    const i = ids[memberOrder[k]];
    const s = slotOrder[k];
    const jitter = 1 + cfg.slotJitter * hashSigned(hash32((world.noiseKey[i] ^ SALT_SLOT) >>> 0));
    const ox = tx[s] * spacing * jitter;
    const oy = ty[s] * spacing * jitter;
    // Keep the slot in open water: pull it towards the destination until clear.
    let sx = dx0;
    let sy = dy0;
    for (let step = 10; step > 0; step--) {
      const qx = dx0 + (ox * step) / 10;
      const qy = dy0 + (oy * step) / 10;
      if (isClear(arena, qx, qy, clearR)) {
        sx = qx;
        sy = qy;
        break;
      }
    }
    if (world.roles.body[i] === 1) {
      // Specialist slots are kept outside the egg keep-out ring.
      const kp = keepOutSlot(world, sx, sy, clearR);
      sx = kp[0];
      sy = kp[1];
    }
    assignTarget(world, i, ORDER_MOVE, g, sx, sy, settle);
    o.orderedSince[i] = world.tick;
    // F1: this accepted Move supersedes anything pending for the unit this tick.
    breakPendingPair(world, i);
  }
  o.version++;
  return true;
}

/** Cancels the orders of the n given units; they resume autonomy. Autonomous units are unchanged. */
export function applyResume(world: World, ids: Int32Array, n: number): void {
  for (let k = 0; k < n; k++) {
    const i = ids[k];
    if (world.orders.order[i] !== ORDER_NONE) {
      finishOrder(world, i, OUTCOME_CANCELLED);
      // F1: only a Resume that actually cancelled an order breaks a pending pair.
      breakPendingPair(world, i);
    }
  }
}

const keepOutOut = new Float64Array(2);

/**
 * Moves (x, y) radially out of the egg keep-out ring (with a Blocker body), if
 * needed, keeping it in open water. Returns a shared scratch [x, y].
 */
function keepOutSlot(world: World, x: number, y: number, clearR: number): Float64Array {
  keepOutOut[0] = x;
  keepOutOut[1] = y;
  const rB = blockerRadius(world);
  if (!inKeepOut(world, x, y, rB)) return keepOutOut;
  const { eggX, eggY } = world.arena;
  let dx = x - eggX;
  let dy = y - eggY;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d < 1e-9) {
    dx = 0;
    dy = 1;
  } else {
    dx /= d;
    dy /= d;
  }
  const k = keepOutRadius(world) + rB + PROJECT_EPSILON;
  if (
    projectDestination(world.arena, clearR, eggX + dx * k, eggY + dy * k, keepOutOut) ===
    PROJECT_INVALID
  ) {
    keepOutOut[0] = x;
    keepOutOut[1] = y;
  }
  return keepOutOut;
}

/**
 * Hold (Phase 1C.1A.3): each of the n validated units station-keeps at its
 * CURRENT position (captured now, at command application) for
 * roles.hold.seconds. Rejected per unit (counted by reason): already holding
 * (no refresh), on cooldown, or a specialist body inside the egg keep-out ring.
 * Returns the number of units that started holding.
 */
export function applyHold(world: World, ids: Int32Array, n: number, team: number): number {
  const o = world.orders;
  const r = world.roles;
  const rej = team * REJECT_COUNT;
  const holdTicks = Math.max(
    1,
    Math.round(world.config.roles.hold.seconds * world.config.sim.tickRate),
  );
  let accepted = 0;
  for (let k = 0; k < n; k++) {
    const i = ids[k];
    if (o.order[i] === ORDER_HOLD) {
      r.holdRejected[rej + REJECT_ALREADY]++;
      continue;
    }
    if (world.tick < o.holdCooldownUntil[i]) {
      r.holdRejected[rej + REJECT_COOLDOWN]++;
      continue;
    }
    if (r.body[i] === 1 && inKeepOut(world, world.posX[i], world.posY[i], r.radius[i])) {
      r.holdRejected[rej + REJECT_KEEPOUT]++;
      continue;
    }
    if (o.order[i] === ORDER_MOVE) {
      o.outcomes[OUTCOME_SUPERSEDED]++;
      detach(world, i);
    } else if (o.order[i] === ORDER_RECOVER) detach(world, i);
    assignTarget(world, i, ORDER_HOLD, -1, world.posX[i], world.posY[i], 0);
    o.holdUntil[i] = world.tick + holdTicks;
    o.holding[team]++;
    accepted++;
    // F1: accepted Hold for this unit (pairs with a Morph accepted this tick).
    notePairHold(world, i);
  }
  if (accepted > 0) {
    r.holdAccepted[team] += accepted;
    r.version++;
    o.version++;
  }
  return accepted;
}

const TIE_EPSILON = 1e-6;

function pointSegmentDistance(
  x: number,
  y: number,
  a: { readonly x: number; readonly y: number },
  b: { readonly x: number; readonly y: number },
): number {
  const ex = b.x - a.x;
  const ey = b.y - a.y;
  const len2 = ex * ex + ey * ey;
  let t = len2 > 0 ? ((x - a.x) * ex + (y - a.y) * ey) / len2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(a.x + t * ex - x, a.y + t * ey - y);
}

/**
 * Picks the lane and waypoint from unit i's CURRENT position: the waypoint with
 * a clear line of sight that minimises distance + remaining route length
 * (ties keep the current lane). Because the remaining length is included, a
 * unit never returns to an earlier waypoint unnecessarily.
 *
 * If no waypoint is in sight (e.g. pushed into a crease under a lobe), the
 * unit gets an internal RECOVERY move to the rim point that minimises
 * |unit -> rim| + |rim -> waypoint| + remaining route, over rim points it can
 * see that can see a waypoint; on arrival it resumes again. Only if even that
 * fails is the cheapest waypoint used blind. (Checkpoint B replaces this with
 * the navigation graph.)
 */
export function resumeAutonomy(world: World, i: number): void {
  // Autonomous Blockers (and morphing units) station-keep where they are: they
  // never follow the lanes to the egg (steering keeps them out of the keep-out ring).
  if (world.roles.body[i] === 1 || world.roles.role[i] === ROLE_BLOCKER) {
    setStation(world, i);
    return;
  }
  const arena = world.arena;
  const team = world.team[i];
  const lanes = arena.lanes[team];
  const x = world.posX[i];
  const y = world.posY[i];
  const sight = world.config.racer.radius + world.config.orders.resumeSightMargin;
  const current = world.lane[i];
  let best = Infinity;
  let bestLane = current;
  let bestWp = world.waypoint[i];
  let bestTie = Infinity;
  let blindBest = Infinity;
  let blindLane = current;
  let blindWp = bestWp;
  for (let n = 0; n < LANE_COUNT; n++) {
    const lane = n === 0 ? current : n <= current ? n - 1 : n;
    const wps = lanes[lane];
    const suffix = arena.laneSuffix[team][lane];
    for (let w = 0; w < wps.length; w++) {
      const cost = Math.hypot(wps[w].x - x, wps[w].y - y) + suffix[w];
      if (cost < blindBest) {
        blindBest = cost;
        blindLane = lane;
        blindWp = w;
      }
      if (cost > best + TIE_EPSILON) continue;
      // Lanes share the egg waypoint: on a tie, prefer the lane whose own
      // route segment into the waypoint passes closest to the unit.
      const tie = w > 0 ? pointSegmentDistance(x, y, wps[w - 1], wps[w]) : 0;
      if (cost > best - TIE_EPSILON && tie >= bestTie) continue;
      if (segmentClearance(arena, x, y, wps[w].x, wps[w].y) < sight) continue;
      best = cost;
      bestTie = tie;
      bestLane = lane;
      bestWp = w;
    }
  }
  if (best === Infinity) {
    const o = world.orders;
    // A unit pressed against tissue has point clearance == its radius, so the
    // leg out to the rim only has to stay no closer to tissue than it already is.
    const exit = Math.min(sight, segmentClearance(arena, x, y, x, y)) - PROJECT_EPSILON;
    let rimBest = Infinity;
    let rim = -1;
    for (let n = 0; n < o.rimCount; n++) {
      const rx = o.rimX[n];
      const ry = o.rimY[n];
      const toRim = Math.hypot(rx - x, ry - y);
      if (toRim >= rimBest || segmentClearance(arena, x, y, rx, ry) < exit) continue;
      for (let lane = 0; lane < LANE_COUNT; lane++) {
        const wps = lanes[lane];
        const suffix = arena.laneSuffix[team][lane];
        for (let w = 0; w < wps.length; w++) {
          const cost = toRim + Math.hypot(wps[w].x - rx, wps[w].y - ry) + suffix[w];
          if (cost >= rimBest) continue;
          if (segmentClearance(arena, rx, ry, wps[w].x, wps[w].y) < sight) continue;
          rimBest = cost;
          rim = n;
          bestLane = lane;
          bestWp = w;
        }
      }
    }
    if (rim >= 0) {
      const cfg = world.config.orders;
      assignTarget(
        world,
        i,
        ORDER_RECOVER,
        -1,
        o.rimX[rim],
        o.rimY[rim],
        cfg.settleTolerances * cfg.arriveTolerance,
      );
      o.recoveries++;
      o.version++;
    } else {
      bestLane = blindLane;
      bestWp = blindWp;
    }
  }
  world.lane[i] = bestLane;
  world.waypoint[i] = bestWp;
}

/**
 * Per-tick order pass (after integration): completion, stuck detection and
 * timeout. Skipped entirely when no unit has an order.
 */
export function updateOrders(world: World): void {
  const o = world.orders;
  if (o.active === 0) return;
  const cfg = world.config.orders;
  const tol2 = cfg.arriveTolerance * cfg.arriveTolerance;
  const settled2 = cfg.settledTolerance * cfg.settledTolerance;
  const window = cfg.stuckWindowTicks;
  const timeoutTicks = cfg.orderTimeoutSeconds * world.config.sim.tickRate;
  const { posX, posY, alive, state } = world;
  for (let i = 0; i < world.capacity; i++) {
    if (o.order[i] === ORDER_NONE) continue;
    if (alive[i] === 0 || state[i] !== STATE_SWIMMING) {
      detach(world, i);
      continue;
    }
    if (o.order[i] === ORDER_HOLD) {
      // Expires after exactly hold.seconds of simulated time (the step at holdUntil - 1).
      if (world.tick + 1 >= o.holdUntil[i]) {
        world.roles.holdExpired[world.team[i]]++;
        detach(world, i);
        // Natural expiry: the first step without the Hold is holdUntil, so the
        // cooldown runs from there (Hold at a -> next Hold accepted at a + 300).
        o.holdCooldownUntil[i] =
          o.holdUntil[i] +
          Math.round(world.config.roles.hold.cooldownSeconds * world.config.sim.tickRate);
        resumeAutonomy(world, i);
      }
      continue;
    }
    const dx = posX[i] - o.slotX[i];
    const dy = posY[i] - o.slotY[i];
    const d2 = dx * dx + dy * dy;
    if (d2 <= tol2) {
      finishOrder(world, i, OUTCOME_COMPLETED);
      continue;
    }
    // Passing the slot's plane completes the order only close to the slot.
    const passed = dx * o.planeX[i] + dy * o.planeY[i] > 0;
    if (passed && d2 <= o.settleR[i] * o.settleR[i]) {
      finishOrder(world, i, OUTCOME_COMPLETED);
      continue;
    }
    const age = world.tick - o.orderTick[i] + 1;
    if (age >= timeoutTicks) {
      finishOrder(world, i, OUTCOME_TIMEOUT);
      continue;
    }
    if (age % window === 0) {
      // Progress = improvement of the BEST distance so far, so jostling in a
      // crowd (distance up and down) does not count as progress, while a
      // detour that later gets closer does.
      const d = Math.sqrt(d2);
      const ref = o.progressRef[i];
      o.stuckStrikes[i] = ref - d < cfg.stuckMinProgress ? o.stuckStrikes[i] + 1 : 0;
      if (d < ref) o.progressRef[i] = d;
      if (o.stuckStrikes[i] > 0 && d2 <= settled2) {
        // Settled: stalled just short of the slot (bounded by settledTolerance).
        finishOrder(world, i, OUTCOME_COMPLETED);
      } else if (o.stuckStrikes[i] >= cfg.stuckWindows) finishOrder(world, i, OUTCOME_STUCK);
    }
  }
}
