/**
 * Match creation and reset: seeded, deterministic spawning.
 *
 * Spawning (Blue half; Red is the exact mirror):
 * 1. Stratified placement: the spawn rectangle is divided into a grid of
 *    cells, keeping only cells inside the rectangle's inscribed ellipse
 *    (an organic cloud rather than a rigid block). A seeded shuffle chooses
 *    which cells are used, and each unit is jittered inside its cell. This
 *    gives an even crowd without units stacked on top of each other.
 *    Each position is checked for full clearance (walls and obstacles);
 *    blocked samples are retried, and an invalid configuration throws.
 * 2. Lane assignment: exactly half the units take the flank. Units are
 *    ranked by x plus seeded jitter (ARENA.laneMixing), and the leftmost
 *    half take the flank (which leaves on the left), so streams do not
 *    criss-cross at the start.
 * 3. Heading: towards the first waypoint of the unit's lane, with a small
 *    seeded deviation (vector maths only; no trig in the simulation).
 * 4. Traits: max speed, turn rate and wander amplitude are sampled per unit.
 *    The max turn angle per tick (theta) is stored as polynomial cos/sin
 *    (Taylor series), so the simulation never calls Math.cos/Math.sin.
 */
import { LANE_CHANNEL, LANE_FLANK } from '../config/arena';
import type { MatchConfig } from '../config';
import { buildArena, isClear, mirrorX, TEAM_BLUE, TEAM_RED } from './arena';
import { fnv1a, fnv1aU32, FNV_OFFSET_BASIS } from './hash';
import { polyCos, polySin } from './poly';
import { createRng, nextFloat, nextU32, range, type Rng } from './rng';
import { buildRimPoints } from './orders';
import {
  allocateWorld,
  NO_BAND,
  resetOrders,
  resetRoles,
  resetStats,
  STATE_SWIMMING,
  type World,
} from './world';

/** Max deviation of the initial heading, as a fraction of the lateral unit vector. */
const HEADING_JITTER = 0.35;

export function createMatch(config: MatchConfig, seed: number): World {
  const world = allocateWorld(config, buildArena(config.arena));
  buildRimPoints(world);
  resetMatch(world, seed);
  return world;
}

/**
 * Re-initialises an existing world in place for a new seed. Reuses every
 * buffer, so repeated demo restarts do not allocate new unit storage.
 */
export function resetMatch(world: World, seed: number): void {
  const seedU32 = seed >>> 0;
  world.seed = seedU32;
  world.tick = 0;
  resetStats(world.stats);
  const rng = createRng(seedU32);
  spawnBlue(world, rng);
  mirrorToRed(world);
  world.prevX.set(world.posX);
  world.prevY.set(world.posY);
  world.prevHeadX.set(world.headX);
  world.prevHeadY.set(world.headY);
  world.orbitBand.fill(NO_BAND);
  world.orbitUX.fill(0);
  world.orbitUY.fill(0);
  world.orbitR.fill(0);
  world.orbitBase.fill(0);
  world.orbitOmega.fill(0);
  world.arrivalTick.fill(-1);
  resetOrders(world.orders, world.match);
  resetRoles(world.roles, world.config.racer.radius);
}

/**
 * Grid over a w x h rectangle, keeping only cells whose centre lies inside the
 * inscribed ellipse, so the army forms an organic cloud rather than a block.
 * Starts with enough cells for the ellipse (pi/4 of the rectangle's area,
 * plus slack) and grows until at least n candidate cells exist.
 */
function ellipseCells(
  n: number,
  w: number,
  h: number,
): { cols: number; rows: number; cells: Int32Array; count: number } {
  let target = Math.ceil(((n * 4) / Math.PI) * 1.15);
  for (;;) {
    const cols = Math.max(1, Math.ceil(Math.sqrt((target * w) / h)));
    const rows = Math.max(1, Math.ceil(target / cols));
    const cells = new Int32Array(cols * rows);
    let count = 0;
    for (let c = 0; c < cols * rows; c++) {
      const ex = ((c % cols) + 0.5) / cols - 0.5;
      const ey = (Math.floor(c / cols) + 0.5) / rows - 0.5;
      if (ex * ex + ey * ey <= 0.25) cells[count++] = c;
    }
    if (count >= n) return { cols, rows, cells, count };
    target = Math.ceil(target * 1.1);
  }
}

function spawnBlue(world: World, rng: Rng): void {
  const n = world.perTeam;
  const { arena } = world;
  const r = world.config.racer.radius;
  const region = arena.spawn[TEAM_BLUE];
  const w = region.x1 - region.x0;
  const h = region.y1 - region.y0;

  const { cols, rows, cells, count } = ellipseCells(n, w, h);
  const cellW = w / cols;
  const cellH = h / rows;

  // Seeded Fisher-Yates shuffle of candidate cells; the first n are used.
  for (let c = count - 1; c > 0; c--) {
    const j = nextU32(rng) % (c + 1);
    const t = cells[c];
    cells[c] = cells[j];
    cells[j] = t;
  }

  for (let i = 0; i < n; i++) {
    const cell = cells[i];
    const cx = cell % cols;
    const cy = (cell - cx) / cols;
    let placed = false;
    for (let attempt = 0; attempt < world.config.sim.spawnAttempts; attempt++) {
      const x = region.x0 + (cx + nextFloat(rng)) * cellW;
      const y = region.y0 + (cy + nextFloat(rng)) * cellH;
      if (isClear(arena, x, y, r)) {
        world.posX[i] = x;
        world.posY[i] = y;
        placed = true;
        break;
      }
    }
    if (!placed) {
      throw new Error(
        `Spawn cell (${cx}, ${cy}) is blocked: the Blue spawn region overlaps an obstacle or wall.`,
      );
    }
    world.laneOffset[i] = range(rng, -1, 1);
    world.noiseKey[i] = nextU32(rng);
    const racer = world.config.racer;
    world.maxSpeed[i] = range(rng, racer.speedMin, racer.speedMax);
    const theta = range(rng, racer.turnRateMin, racer.turnRateMax) / world.config.sim.tickRate;
    world.turnC[i] = polyCos(theta);
    world.turnS[i] = polySin(theta);
    world.wanderAmp[i] = range(rng, racer.wanderMin, racer.wanderMax);
  }

  // Lane assignment: exact 50/50, leftmost (jittered) half takes the flank.
  const mixing = world.config.arena.laneMixing;
  const keys = new Float64Array(n);
  const order = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    keys[i] = world.posX[i] + range(rng, -mixing, mixing);
    order[i] = i;
  }
  order.sort((a, b) => keys[a] - keys[b] || a - b);
  const flankCount = Math.floor(n / 2);
  for (let k = 0; k < n; k++) {
    world.lane[order[k]] = k < flankCount ? LANE_FLANK : LANE_CHANNEL;
  }

  // Initial heading towards the first waypoint, with seeded deviation.
  for (let i = 0; i < n; i++) {
    const wp = arena.lanes[TEAM_BLUE][world.lane[i]][0];
    let dx = wp.x - world.posX[i];
    let dy = wp.y - world.posY[i];
    let len = Math.sqrt(dx * dx + dy * dy);
    if (len < 1e-6) {
      dx = 1;
      dy = 0;
      len = 1;
    }
    dx /= len;
    dy /= len;
    const j = range(rng, -HEADING_JITTER, HEADING_JITTER);
    let hx = dx - dy * j;
    let hy = dy + dx * j;
    const hl = Math.sqrt(hx * hx + hy * hy);
    hx /= hl;
    hy /= hl;
    world.headX[i] = hx;
    world.headY[i] = hy;
    world.speed[i] = 0;
    world.team[i] = TEAM_BLUE;
    world.waypoint[i] = 0;
    world.state[i] = STATE_SWIMMING;
    world.alive[i] = 1;
  }
}

/** Red unit perTeam+i is the exact mirror image of Blue unit i. */
function mirrorToRed(world: World): void {
  const n = world.perTeam;
  const width = world.arena.width;
  for (let i = 0; i < n; i++) {
    const j = n + i;
    world.posX[j] = mirrorX(width, world.posX[i]);
    world.posY[j] = world.posY[i];
    world.headX[j] = -world.headX[i];
    world.headY[j] = world.headY[i];
    world.speed[j] = world.speed[i];
    world.laneOffset[j] = -world.laneOffset[i];
    world.noiseKey[j] = world.noiseKey[i];
    world.maxSpeed[j] = world.maxSpeed[i];
    world.turnC[j] = world.turnC[i];
    world.turnS[j] = world.turnS[i];
    world.wanderAmp[j] = world.wanderAmp[i];
    world.team[j] = TEAM_RED;
    world.lane[j] = world.lane[i];
    world.waypoint[j] = world.waypoint[i];
    world.state[j] = world.state[i];
    world.alive[j] = world.alive[i];
  }
}

/**
 * Deterministic fingerprint of the simulation state. Two worlds with the same
 * config, seed and tick count must produce the same hash.
 */
export function hashWorld(world: World): number {
  let h = fnv1aU32(world.tick, FNV_OFFSET_BASIS);
  h = fnv1aU32(world.seed, h);
  h = fnv1aU32(world.capacity, h);
  for (const arr of [
    world.posX,
    world.posY,
    world.prevX,
    world.prevY,
    world.headX,
    world.headY,
    world.prevHeadX,
    world.prevHeadY,
    world.speed,
    world.laneOffset,
    world.noiseKey,
    world.maxSpeed,
    world.turnC,
    world.turnS,
    world.wanderAmp,
    world.team,
    world.lane,
    world.waypoint,
    world.state,
    world.alive,
  ]) {
    h = fnv1a(arr, h);
  }
  return h;
}

/**
 * Fingerprint of the demonstration arrival state (orbit assignment and
 * counters). Kept separate from hashWorld so that hashWorld's pinned values
 * continue to verify that pre-arrival navigation is unchanged.
 */
export function hashArrival(world: World): number {
  let h = fnv1aU32(world.tick, FNV_OFFSET_BASIS);
  for (const arr of [
    world.orbitBand,
    world.orbitUX,
    world.orbitUY,
    world.orbitR,
    world.orbitBase,
    world.orbitOmega,
    world.arrivalTick,
    world.stats.arrived,
    world.stats.orbiting,
    world.stats.absorbed,
    world.stats.bandFill,
  ]) {
    h = fnv1a(arr, h);
  }
  return h;
}

/**
 * Fingerprint of player orders and command groups (Phase 1C.1). Separate from
 * hashWorld so its pinned pre-arrival values stay valid.
 */
export function hashOrders(world: World): number {
  const o = world.orders;
  let h = fnv1aU32(world.tick, FNV_OFFSET_BASIS);
  h = fnv1aU32(o.active, h);
  h = fnv1aU32(o.activeMoves[0], h);
  h = fnv1aU32(o.activeMoves[1], h);
  h = fnv1aU32(o.commandsApplied, h);
  h = fnv1aU32(o.commandsRejected, h);
  h = fnv1aU32(o.recoveries, h);
  for (const arr of [
    o.order,
    o.group,
    o.slotX,
    o.slotY,
    o.planeX,
    o.planeY,
    o.settleR,
    o.orderTick,
    o.progressRef,
    o.stuckStrikes,
    o.orderedSince,
    o.groupActive,
    o.groupTeam,
    o.groupX,
    o.groupY,
    o.groupMembers,
    o.groupIssueTick,
    o.groupSeq,
    o.outcomes,
    // A.1.3 Stage 5 (F1): the persistent pairing flag decides a future
    // release, so it is hashed. This changes the hashOrders schema: values are
    // not comparable with earlier checkpoints (hashWorld is unchanged).
    // pairTick / pairBits are within-tick scratch and are not hashed.
    o.paired,
  ]) {
    h = fnv1a(arr, h);
  }
  return h;
}

/** Fingerprint of the competitive result. */
export function hashResult(world: World): number {
  const m = world.match;
  let h = fnv1aU32(world.tick, FNV_OFFSET_BASIS);
  h = fnv1aU32(m.result, h);
  h = fnv1aU32(m.reason, h);
  h = fnv1aU32(m.resultTick >>> 0, h);
  h = fnv1a(m.contacts, h);
  h = fnv1a(m.contactUnit, h);
  return h;
}
