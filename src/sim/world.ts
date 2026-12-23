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
  };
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
