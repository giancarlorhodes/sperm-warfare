/**
 * World state: parallel typed arrays, one element per unit, preallocated at
 * match creation and reused across restarts. A unit's ID is its index.
 *
 * Layout: Blue units occupy [0, perTeam), Red units [perTeam, 2*perTeam).
 * Blue unit i and Red unit perTeam+i are MIRROR PARTNERS (same traits,
 * mirrored position and heading).
 *
 * Staged layout: health, orders and other later-phase arrays are added in
 * the phase that needs them, still preallocated to capacity.
 */
import { LANE_COUNT } from '../config/arena';
import type { MatchConfig } from '../config';
import { TEAM_COUNT, type Arena } from './arena';

/** Navigating towards the egg. */
export const STATE_SWIMMING = 0;
/** Arrived in the demonstration zone and circling the egg in an orbit band. */
export const STATE_ORBITING = 1;
/**
 * Arrived when its team's orbit capacity was full: removed from movement and
 * the grid (zero per-tick cost), still counted as arrived. Rendered fading
 * into the egg.
 */
export const STATE_ABSORBED = 2;
/** orbitBand value for a unit that is not orbiting. */
export const NO_BAND = 255;

/** Per-unit order kinds (orders.order). */
export const ORDER_NONE = 0;
export const ORDER_MOVE = 1;
/**
 * Internal recovery move (not a player order): a resumed unit with no lane
 * waypoint in sight first swims to a clear rim point beside the tissue.
 */
export const ORDER_RECOVER = 2;

/** How an order ended (orders.outcomes index; developer diagnostics). */
export const OUTCOME_COMPLETED = 0;
export const OUTCOME_SUPERSEDED = 1;
export const OUTCOME_CANCELLED = 2;
export const OUTCOME_STUCK = 3;
export const OUTCOME_TIMEOUT = 4;
/** A unit ID in a command that was rejected (wrong team, out of range, not swimming). */
export const OUTCOME_INVALID = 5;
export const OUTCOME_COUNT = 6;

/** Rim points per obstacle circle (see OrderState.rimX). */
export const RIM_DIRECTIONS = 8;

/** Rim storage: 8 per circle plus 2 crease points per circle pair. */
export function rimCapacity(circles: number): number {
  return circles * RIM_DIRECTIONS + circles * (circles - 1);
}

/** Competitive match result (match.result). */
export const RESULT_NONE = 0;
export const RESULT_BLUE = 1;
export const RESULT_RED = 2;
export const RESULT_DRAW = 3;

/** Why the match ended (match.reason). */
export const REASON_NONE = 0;
export const REASON_CONTACT = 1;
export const REASON_NO_RACERS = 2;
export const REASON_TIME_LIMIT = 3;

/**
 * Player orders and command groups (Phase 1C.1). Per-unit arrays are sized to
 * capacity; groups come from a preallocated pool. Only units with
 * order === ORDER_MOVE use the other per-unit fields.
 */
export interface OrderState {
  readonly order: Uint8Array;
  /** Group index, or -1. */
  readonly group: Int16Array;
  /** Absolute world position of the unit's formation slot. */
  readonly slotX: Float32Array;
  readonly slotY: Float32Array;
  /** Unit normal of the slot's completion plane (direction from issue position to slot). */
  readonly planeX: Float32Array;
  readonly planeY: Float32Array;
  /** Plane completion only counts within this distance of the slot. */
  readonly settleR: Float32Array;
  /** Tick the current order was applied. */
  readonly orderTick: Int32Array;
  /** Distance to the slot at the start of the current stuck window. */
  readonly progressRef: Float32Array;
  /** Consecutive stuck windows without enough progress. */
  readonly stuckStrikes: Uint8Array;
  /** Tick of the unit's most recent Move order, or -1 if it was never ordered. */
  readonly orderedSince: Int32Array;
  /** Units that currently have an order, including internal recovery moves (skips the order pass when 0). */
  active: number;
  /** Per team: units following a player Move order (excludes internal recovery moves). */
  readonly activeMoves: Int32Array;
  /** Incremented whenever orders or groups change (renderers redraw markers). */
  version: number;

  readonly groupActive: Uint8Array;
  readonly groupTeam: Uint8Array;
  readonly groupX: Float32Array;
  readonly groupY: Float32Array;
  readonly groupMembers: Int32Array;
  readonly groupIssueTick: Int32Array;
  /** Sequence number of the command that created the group. */
  readonly groupSeq: Int32Array;

  /** Cumulative order outcomes per OUTCOME_* for the match. */
  readonly outcomes: Int32Array;
  commandsApplied: number;
  commandsRejected: number;
  /** Internal recovery moves started (units resumed with no waypoint in sight). */
  recoveries: number;

  /** Static rim points around the tissue (recovery targets), and their count. */
  readonly rimX: Float32Array;
  readonly rimY: Float32Array;
  rimCount: number;

  /** Hex-lattice formation offsets (unit spacing), nearest the centre first. */
  readonly slotTableX: Float32Array;
  readonly slotTableY: Float32Array;
  /** Scratch for command application (never hashed). */
  readonly scratchIds: Int32Array;
  readonly scratchKey: Float64Array;
  readonly scratchSlot: Int32Array;
  readonly scratchSlotKey: Float64Array;
}

/** Competitive result. Stays RESULT_NONE in simulation (demo) mode. */
export interface MatchState {
  result: number;
  reason: number;
  /** world.tick at which the result was decided, or -1. */
  resultTick: number;
  /** Units of each team that touched the membrane on the deciding tick. */
  readonly contacts: Int32Array;
  /** Lowest ID per team that touched the membrane on the deciding tick, or -1. */
  readonly contactUnit: Int32Array;
}

/** Uniform spatial grid, rebuilt every tick with a counting sort. */
export interface Grid {
  readonly cellSize: number;
  readonly cols: number;
  readonly rows: number;
  /** cellStart[c]..cellStart[c+1] indexes cellItems for cell c (length cells + 1). */
  readonly cellStart: Int32Array;
  /** Unit IDs grouped by cell, ascending ID within each cell. */
  readonly cellItems: Int32Array;
  /** Cell of each unit, or -1 when the unit is not in the grid (absorbed/dead). */
  readonly cellOf: Int32Array;
  /** Scratch write cursor per cell. */
  readonly cursor: Int32Array;
  /** Number of units currently in the grid. */
  count: number;
}

/** Deterministic counters; cheap integers updated by the simulation. */
export interface SimStats {
  /** Separation candidates examined during the last tick. */
  candidatesChecked: number;
  /** Separation neighbours used during the last tick. */
  neighborsAccepted: number;
  /** Collision fallbacks (unit returned to its last valid position) during the last tick. */
  collisionFallbacks: number;
  /** Collision fallbacks since the match started. */
  totalCollisionFallbacks: number;
  /** Arrivals per [team * LANE_COUNT + lane]. */
  readonly arrived: Int32Array;
  /** Sum of arrival ticks per [team * LANE_COUNT + lane] (for mean arrival time). */
  readonly arrivalTickSum: Float64Array;
  /** First / last arrival tick per [team * LANE_COUNT + lane], -1 if none. */
  readonly firstArrivalTick: Int32Array;
  readonly lastArrivalTick: Int32Array;
  /** Units currently ORBITING, per team. */
  readonly orbiting: Int32Array;
  /** Units ABSORBED, per team. */
  readonly absorbed: Int32Array;
  /** Orbiting units per [team * orbitBands + band]. */
  readonly bandFill: Int32Array;
}

export interface World {
  readonly config: MatchConfig;
  readonly arena: Arena;
  readonly capacity: number;
  readonly perTeam: number;
  seed: number;
  tick: number;

  // Kinematics (current and previous tick, for render interpolation).
  readonly posX: Float32Array;
  readonly posY: Float32Array;
  readonly prevX: Float32Array;
  readonly prevY: Float32Array;
  /** Heading as a unit vector. Velocity = heading * speed (no sideways sliding). */
  readonly headX: Float32Array;
  readonly headY: Float32Array;
  readonly prevHeadX: Float32Array;
  readonly prevHeadY: Float32Array;
  readonly speed: Float32Array;

  // Per-unit traits (constant for a match, shared by mirror partners).
  /** Lateral slot within the lane, in [-1, 1] (negated for Red so partners mirror). */
  readonly laneOffset: Float32Array;
  /** Seed for stateless per-unit noise (wander, animation desync). */
  readonly noiseKey: Uint32Array;
  readonly maxSpeed: Float32Array;
  /** cos/sin of the max turn angle per tick (polynomial; no trig in the sim). */
  readonly turnC: Float32Array;
  readonly turnS: Float32Array;
  /** Wander amplitude (fraction of the seek direction). */
  readonly wanderAmp: Float32Array;

  // Discrete state.
  readonly team: Uint8Array;
  readonly lane: Uint8Array;
  readonly waypoint: Uint8Array;
  readonly state: Uint8Array;
  readonly alive: Uint8Array;

  // Steering scratch: written in pass 1, read in pass 2 (never hashed).
  readonly desX: Float32Array;
  readonly desY: Float32Array;
  readonly desSpeed: Float32Array;
  readonly pushX: Float32Array;
  readonly pushY: Float32Array;

  // Demonstration arrival (see arrival.ts). Valid only for ORBITING / ABSORBED units.
  /** Orbit band index (0 = innermost), or NO_BAND. */
  readonly orbitBand: Uint8Array;
  /** Unit vector from the egg centre to the unit's orbit anchor (rotated each tick). */
  readonly orbitUX: Float32Array;
  readonly orbitUY: Float32Array;
  /** Current orbit radius (eases towards the band). */
  readonly orbitR: Float32Array;
  /** Per-unit target radius inside its band (band centre + fixed jitter). */
  readonly orbitBase: Float32Array;
  /** Signed orbit angle per tick at full ramp (+ clockwise on screen for Blue). */
  readonly orbitOmega: Float32Array;
  /** Tick at which the unit arrived (orbit ramp, absorption fade), or -1. */
  readonly arrivalTick: Int32Array;
  /** Orbit slots per team in each band (derived from band circumference and slotSpacing). */
  readonly bandCapacity: Int32Array;

  readonly grid: Grid;
  /** Scratch for fair K-nearest neighbour sampling (size = separationNeighborCap). */
  readonly nbIdx: Int32Array;
  readonly nbD2: Float64Array;
  readonly nbKey: Uint32Array;

  readonly stats: SimStats;
  readonly orders: OrderState;
  readonly match: MatchState;
}

/**
 * Hex-lattice points with unit spacing, sorted by distance from the origin
 * (ties by y, then x). Arithmetic only; built once per world.
 */
export function buildSlotTable(n: number): { x: Float32Array; y: Float32Array } {
  const rowH = Math.sqrt(3) / 2;
  const radius = Math.ceil(Math.sqrt((n * rowH) / Math.PI)) + 2;
  const pts: [number, number, number][] = [];
  for (let j = -radius * 2; j <= radius * 2; j++) {
    for (let i = -radius * 2; i <= radius * 2; i++) {
      const x = i + ((j & 1) !== 0 ? 0.5 : 0);
      const y = j * rowH;
      pts.push([x * x + y * y, y, x]);
    }
  }
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  const x = new Float32Array(n);
  const y = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    x[k] = pts[k][2];
    y[k] = pts[k][1];
  }
  return { x, y };
}

export function allocateWorld(config: MatchConfig, arena: Arena): World {
  const perTeam = config.perTeam;
  const capacity = perTeam * 2;
  const f32 = () => new Float32Array(capacity);
  const u8 = () => new Uint8Array(capacity);

  // Grid cells tile the arena exactly (width / cols), so mirrored cells line up.
  const cols = Math.max(1, Math.floor(arena.width / config.racer.separationRadius));
  const cellSize = arena.width / cols;
  const rows = Math.max(1, Math.ceil(arena.height / cellSize));
  const cells = cols * rows;
  const k = config.racer.separationNeighborCap;
  const slots = TEAM_COUNT * LANE_COUNT;
  const groups = config.orders.maxGroups;
  const slotTable = buildSlotTable(perTeam);
  const bands = config.arrival.orbitBands;
  const bandCapacity = new Int32Array(bands);
  const slot = config.arrival.slotSpacing * config.racerScale;
  for (let b = 0; b < bands; b++) {
    // Circumference / slot spacing, split evenly between the two teams.
    bandCapacity[b] = Math.floor((2 * Math.PI * arena.bandRadius[b]) / slot / TEAM_COUNT);
  }

  return {
    config,
    arena,
    capacity,
    perTeam,
    seed: 0,
    tick: 0,
    posX: f32(),
    posY: f32(),
    prevX: f32(),
    prevY: f32(),
    headX: f32(),
    headY: f32(),
    prevHeadX: f32(),
    prevHeadY: f32(),
    speed: f32(),
    laneOffset: f32(),
    noiseKey: new Uint32Array(capacity),
    maxSpeed: f32(),
    turnC: f32(),
    turnS: f32(),
    wanderAmp: f32(),
    team: u8(),
    lane: u8(),
    waypoint: u8(),
    state: u8(),
    alive: u8(),
    desX: f32(),
    desY: f32(),
    desSpeed: f32(),
    pushX: f32(),
    pushY: f32(),
    orbitBand: u8(),
    orbitUX: f32(),
    orbitUY: f32(),
    orbitR: f32(),
    orbitBase: f32(),
    orbitOmega: f32(),
    arrivalTick: new Int32Array(capacity),
    bandCapacity,
    grid: {
      cellSize,
      cols,
      rows,
      cellStart: new Int32Array(cells + 1),
      cellItems: new Int32Array(capacity),
      cellOf: new Int32Array(capacity),
      cursor: new Int32Array(cells),
      count: 0,
    },
    nbIdx: new Int32Array(k),
    nbD2: new Float64Array(k),
    nbKey: new Uint32Array(k),
    stats: {
      candidatesChecked: 0,
      neighborsAccepted: 0,
      collisionFallbacks: 0,
      totalCollisionFallbacks: 0,
      arrived: new Int32Array(slots),
      arrivalTickSum: new Float64Array(slots),
      firstArrivalTick: new Int32Array(slots),
      lastArrivalTick: new Int32Array(slots),
      orbiting: new Int32Array(TEAM_COUNT),
      absorbed: new Int32Array(TEAM_COUNT),
      bandFill: new Int32Array(TEAM_COUNT * bands),
    },
    orders: {
      order: u8(),
      group: new Int16Array(capacity).fill(-1),
      slotX: f32(),
      slotY: f32(),
      planeX: f32(),
      planeY: f32(),
      settleR: f32(),
      orderTick: new Int32Array(capacity),
      progressRef: f32(),
      stuckStrikes: u8(),
      orderedSince: new Int32Array(capacity).fill(-1),
      active: 0,
      activeMoves: new Int32Array(TEAM_COUNT),
      version: 0,
      groupActive: new Uint8Array(groups),
      groupTeam: new Uint8Array(groups),
      groupX: new Float32Array(groups),
      groupY: new Float32Array(groups),
      groupMembers: new Int32Array(groups),
      groupIssueTick: new Int32Array(groups),
      groupSeq: new Int32Array(groups),
      outcomes: new Int32Array(OUTCOME_COUNT),
      commandsApplied: 0,
      commandsRejected: 0,
      recoveries: 0,
      rimX: new Float32Array(rimCapacity(arena.obstacleX.length)),
      rimY: new Float32Array(rimCapacity(arena.obstacleX.length)),
      rimCount: 0,
      slotTableX: slotTable.x,
      slotTableY: slotTable.y,
      scratchIds: new Int32Array(perTeam),
      scratchKey: new Float64Array(perTeam),
      scratchSlot: new Int32Array(perTeam),
      scratchSlotKey: new Float64Array(perTeam),
    },
    match: {
      result: RESULT_NONE,
      reason: REASON_NONE,
      resultTick: -1,
      contacts: new Int32Array(TEAM_COUNT),
      contactUnit: new Int32Array(TEAM_COUNT).fill(-1),
    },
  };
}

/** Clears all orders, groups and the match result (used by resetMatch). */
export function resetOrders(o: OrderState, m: MatchState): void {
  o.order.fill(ORDER_NONE);
  o.group.fill(-1);
  o.slotX.fill(0);
  o.slotY.fill(0);
  o.planeX.fill(0);
  o.planeY.fill(0);
  o.settleR.fill(0);
  o.orderTick.fill(0);
  o.progressRef.fill(0);
  o.stuckStrikes.fill(0);
  o.orderedSince.fill(-1);
  o.active = 0;
  o.activeMoves.fill(0);
  o.version++;
  o.groupActive.fill(0);
  o.groupTeam.fill(0);
  o.groupX.fill(0);
  o.groupY.fill(0);
  o.groupMembers.fill(0);
  o.groupIssueTick.fill(0);
  o.groupSeq.fill(0);
  o.outcomes.fill(0);
  o.commandsApplied = 0;
  o.commandsRejected = 0;
  o.recoveries = 0;
  m.result = RESULT_NONE;
  m.reason = REASON_NONE;
  m.resultTick = -1;
  m.contacts.fill(0);
  m.contactUnit.fill(-1);
}

/** Clears per-match counters (used by resetMatch). */
export function resetStats(stats: SimStats): void {
  stats.candidatesChecked = 0;
  stats.neighborsAccepted = 0;
  stats.collisionFallbacks = 0;
  stats.totalCollisionFallbacks = 0;
  stats.arrived.fill(0);
  stats.arrivalTickSum.fill(0);
  stats.firstArrivalTick.fill(-1);
  stats.lastArrivalTick.fill(-1);
  stats.orbiting.fill(0);
  stats.absorbed.fill(0);
  stats.bandFill.fill(0);
}
