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
/**
 * Hold (Phase 1C.1A.3): station-keep at the anchor (orders.slotX/slotY, the
 * unit's position when the command applied) until orders.holdUntil.
 */
export const ORDER_HOLD = 3;

/** Unit roles (roles.role). Every match starts with 100% Racers. */
export const ROLE_RACER = 0;
export const ROLE_BLOCKER = 1;

/** Why a Morph or Hold request for a unit was rejected (roles.*Rejected[team * REJECT_COUNT + reason]). */
export const REJECT_CAPACITY = 0;
/** Morph: already a Blocker or morphing. Hold: already holding (refresh is not allowed). */
export const REJECT_ALREADY = 1;
/** Inside the egg keep-out ring (Blockers and morphing units only). */
export const REJECT_KEEPOUT = 2;
/** Hold only: the unit's Hold cooldown has not finished. */
export const REJECT_COOLDOWN = 3;
export const REJECT_COUNT = 4;

/** "No role change yet" for roles.roleChangeStep (never equals a real step index). */
export const NO_STEP = -2147483648;

/** Enclosure episode states (roles.encState; A.1.2, sim/emergency.ts). */
export const ENC_NONE = 0;
export const ENC_ACTIVE = 1;
/** The emergency budget is spent: no more emergency grants until physical clearance. */
export const ENC_EXHAUSTED = 2;

/** Kind of a soft-passage window (roles.passKind). */
export const PASS_NORMAL = 0;
export const PASS_EMERGENCY = 1;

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
  /** Per team: units currently holding (ORDER_HOLD). */
  readonly holding: Int32Array;
  /** Hold: the tick at which the unit's Hold ends (valid while order === ORDER_HOLD). */
  readonly holdUntil: Int32Array;
  /** A unit cannot start a Hold before this tick (cooldown after any Hold ends). */
  readonly holdCooldownUntil: Int32Array;
  /**
   * F1 (A.1.3 Stage 5): 1 while the unit's CURRENT Hold was accepted in the
   * same tick as its CURRENT Morph (either order, no accepted Move/Resume for
   * the unit in between). Implies ORDER_HOLD and morphing. A failed paired
   * Morph releases this Hold (step.ts onRollback). Persistent: in hashOrders.
   */
  readonly paired: Uint8Array;
  /**
   * F1 scratch (never hashed): tick of pairBits, and the PAIR_* bits of the
   * commands accepted for the unit in that tick so far (pairing.ts). Read only
   * while pairTick === world.tick, during applyCommands; -1 after a reset.
   */
  readonly pairTick: Int32Array;
  readonly pairBits: Uint8Array;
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

/**
 * Specialist roles (Phase 1C.1A.3). A morph is a ROLE transition, independent
 * of the unit's order. While no unit is a Blocker or morphing (bodies === 0),
 * every role pass is skipped and the all-Racer simulation is bit-identical to
 * earlier phases.
 */
export interface RoleState {
  readonly role: Uint8Array;
  /** 1 while morphing (Racer -> Blocker). A morphing unit can no longer win. */
  readonly morphing: Uint8Array;
  /** 1 for a Blocker or morphing unit: a "specialist body" handled by sim/contacts.ts. */
  readonly body: Uint8Array;
  /** Body radius (Racer radius, growing to the Blocker radius while morphing). */
  readonly radius: Float64Array;
  /** Morph progress in ticks of growth (0..morphTicks). */
  readonly morphProgress: Uint16Array;
  /** Consecutive ticks without room to grow; the morph fails at morphStallTicks. */
  readonly morphStall: Uint8Array;
  /**
   * 1 after a failed morph rolled a unit back inside the egg contact circle:
   * it cannot register a contact until a tick ends with it outside (no phantom contact).
   */
  readonly contactBlocked: Uint8Array;
  /**
   * Step index t (world.tick while step t ran) of the unit's last role change
   * (morph accepted, completed or rolled back); NO_STEP if none. A unit whose
   * role changed in the step that just finished (world.tick - 1) is not
   * eligible to win in that step (FC2).
   */
  readonly roleChangeStep: Int32Array;
  /**
   * Anti-lockdown: the unit squeezes through Blockers (soft contact only)
   * during steps passFrom <= step < passUntil (see obstructsAt).
   */
  readonly passUntil: Int32Array;
  readonly passFrom: Int32Array;
  /** Blocked episode: start tick (NO_STEP = none), last contact/deflection tick, net progress (wu). */
  readonly epStart: Int32Array;
  readonly epLast: Int32Array;
  readonly epProgress: Float64Array;
  /** Tick since which the unit has been continuously blocked without real progress (NO_STEP = free). */
  readonly blockedSince: Int32Array;
  /** Consecutive steps the unit ended with an unresolved overlap (A3). */
  readonly unresolvedTicks: Uint8Array;
  /**
   * Enclosure episode (A.1.2, sim/emergency.ts): ENC_NONE, ENC_ACTIVE or
   * ENC_EXHAUSTED. Starts at the first unresolved hard step; ends ONLY when
   * the Racer is physically clear of every relevant body on the final
   * geometry of a step.
   */
  readonly encState: Uint8Array;
  /** Emergency passages granted in the current enclosure episode (<= emergencyMaxPerEpisode). */
  readonly emergCount: Uint8Array;
  /** Kind of the unit's current/last pass window: PASS_NORMAL or PASS_EMERGENCY. */
  readonly passKind: Uint8Array;
  /** Autonomous Blockers station-keep around this point. */
  readonly stationX: Float32Array;
  readonly stationY: Float32Array;

  /** Per team counts. */
  readonly blockers: Int32Array;
  readonly morphingCount: Int32Array;
  readonly morphAccepted: Int32Array;
  readonly morphCompleted: Int32Array;
  readonly morphFailed: Int32Array;
  readonly holdAccepted: Int32Array;
  readonly holdExpired: Int32Array;
  /** [team * REJECT_COUNT + reason]. */
  readonly morphRejected: Int32Array;
  readonly holdRejected: Int32Array;
  /** Blockers + morphing units, both teams (0 = all role passes skipped). */
  bodies: number;
  /** Contact corrections discarded because the corrected position was not clear of tissue. */
  contactDiscarded: number;
  /** Racers moved back along their step (midpoint or start) by the squeeze fallback. */
  contactBackoffs: number;
  /** Racers separated by the full-overlap push (when no back-off candidate was valid). */
  contactSeparations: number;
  /** Racer-steps that ended with an overlap above contactSlack (none valid). */
  contactUnresolved: number;
  /** Longest run of consecutive unresolved steps for any Racer. */
  maxUnresolvedTicks: number;
  /** Largest Racer-vs-obstructing-body overlap left after contact resolution (wu). */
  maxResidual: number;
  /** Bodies projected out of the egg keep-out ring / returned to prev because they could not be. */
  keepOutProjections: number;
  keepOutFallbacks: number;
  /** Anti-lockdown squeeze-throughs granted. */
  passGrants: number;
  /** Longest continuous blocked-without-progress time (ticks) of any Racer; not capped by the trigger. */
  maxBlockedTicks: number;
  /** Racers with an open enclosure episode (ENC_ACTIVE or ENC_EXHAUSTED); gates updateEmergency. */
  encActive: number;
  /** Diagnostic counters (A.1.2; hashed like the other counters). */
  emergencyGrants: number;
  /** Emergency passages refused because the episode budget was spent. */
  emergencyDenied: number;
  /** Held Racers re-anchored where they escaped (HD-R3). */
  emergencyReanchors: number;
  /** Enclosure episodes ended by verified physical clearance. */
  encEscapes: number;
  /** Normal anti-lockdown grants replaced by an emergency grant in the same step. */
  normalSuperseded: number;
  /** Incremented whenever roles or holds change (renderers redraw). */
  version: number;

  // Scratch (never hashed).
  readonly query: Int32Array;
  readonly corrX: Float64Array;
  readonly corrY: Float64Array;
  /** 1 = corrected this tick (in `touched`); 2 = also hard-contacted by a Blocker (pin tracking). */
  readonly corrMark: Uint8Array;
  readonly touched: Int32Array;
  readonly avoidX: Float64Array;
  readonly avoidY: Float64Array;
  readonly rankIds: Int32Array;
  readonly rankKey: Float64Array;
  /** 1 = this morphing unit grows this tick (updateMorphs pass 1 -> pass 2; cleared in pass 2). */
  readonly growMark: Uint8Array;
  /** Units rolled back this step (updateMorphs pass 2 -> pass 3). */
  readonly rollbackIds: Int32Array;
  /** 1 = a normal anti-lockdown window is due this step (phase d -> updateEmergency; cleared there). */
  readonly normalDue: Uint8Array;
  /** Count of set normalDue entries this step. */
  normalDueCount: number;
  /** Unit seek direction this tick (written by steering while bodies exist). */
  readonly seekX: Float32Array;
  readonly seekY: Float32Array;

  /**
   * Outcome history of recent Morph/Hold commands (U2): a preallocated ring of
   * roles.commandLogSize records, filled when a command applies. Derived player
   * feedback only: the simulation never reads it and it is not hashed.
   */
  readonly cmdSeq: Int32Array;
  readonly cmdTeam: Int32Array;
  readonly cmdKind: Int32Array;
  readonly cmdTick: Int32Array;
  readonly cmdRequested: Int32Array;
  readonly cmdAccepted: Int32Array;
  /** [record * REJECT_COUNT + reason]. */
  readonly cmdRejected: Int32Array;
  /** Records written since reset (the ring holds the last commandLogSize). */
  cmdWritten: number;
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
  readonly roles: RoleState;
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
      holding: new Int32Array(TEAM_COUNT),
      holdUntil: new Int32Array(capacity),
      holdCooldownUntil: new Int32Array(capacity),
      paired: u8(),
      pairTick: new Int32Array(capacity).fill(-1),
      pairBits: u8(),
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
    roles: {
      role: u8(),
      morphing: u8(),
      body: u8(),
      radius: new Float64Array(capacity).fill(config.racer.radius),
      morphProgress: new Uint16Array(capacity),
      morphStall: u8(),
      contactBlocked: u8(),
      roleChangeStep: new Int32Array(capacity).fill(NO_STEP),
      passUntil: new Int32Array(capacity),
      passFrom: new Int32Array(capacity),
      epStart: new Int32Array(capacity).fill(NO_STEP),
      epLast: new Int32Array(capacity).fill(NO_STEP),
      epProgress: new Float64Array(capacity),
      blockedSince: new Int32Array(capacity).fill(NO_STEP),
      unresolvedTicks: u8(),
      encState: u8(),
      emergCount: u8(),
      passKind: u8(),
      stationX: f32(),
      stationY: f32(),
      blockers: new Int32Array(TEAM_COUNT),
      morphingCount: new Int32Array(TEAM_COUNT),
      morphAccepted: new Int32Array(TEAM_COUNT),
      morphCompleted: new Int32Array(TEAM_COUNT),
      morphFailed: new Int32Array(TEAM_COUNT),
      holdAccepted: new Int32Array(TEAM_COUNT),
      holdExpired: new Int32Array(TEAM_COUNT),
      morphRejected: new Int32Array(TEAM_COUNT * REJECT_COUNT),
      holdRejected: new Int32Array(TEAM_COUNT * REJECT_COUNT),
      bodies: 0,
      contactDiscarded: 0,
      contactBackoffs: 0,
      contactSeparations: 0,
      contactUnresolved: 0,
      maxUnresolvedTicks: 0,
      maxResidual: 0,
      keepOutProjections: 0,
      keepOutFallbacks: 0,
      passGrants: 0,
      maxBlockedTicks: 0,
      encActive: 0,
      emergencyGrants: 0,
      emergencyDenied: 0,
      emergencyReanchors: 0,
      encEscapes: 0,
      normalSuperseded: 0,
      version: 0,
      query: new Int32Array(capacity),
      corrX: new Float64Array(capacity),
      corrY: new Float64Array(capacity),
      corrMark: u8(),
      touched: new Int32Array(capacity),
      avoidX: new Float64Array(capacity),
      avoidY: new Float64Array(capacity),
      rankIds: new Int32Array(perTeam),
      rankKey: new Float64Array(perTeam),
      growMark: u8(),
      rollbackIds: new Int32Array(capacity),
      normalDue: u8(),
      normalDueCount: 0,
      seekX: f32(),
      seekY: f32(),
      cmdSeq: new Int32Array(config.roles.commandLogSize),
      cmdTeam: new Int32Array(config.roles.commandLogSize),
      cmdKind: new Int32Array(config.roles.commandLogSize),
      cmdTick: new Int32Array(config.roles.commandLogSize),
      cmdRequested: new Int32Array(config.roles.commandLogSize),
      cmdAccepted: new Int32Array(config.roles.commandLogSize),
      cmdRejected: new Int32Array(config.roles.commandLogSize * REJECT_COUNT),
      cmdWritten: 0,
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
  o.holding.fill(0);
  o.holdUntil.fill(0);
  o.holdCooldownUntil.fill(0);
  o.paired.fill(0);
  o.pairTick.fill(-1);
  o.pairBits.fill(0);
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

/** Restores the all-Racer population (used by resetMatch). */
export function resetRoles(r: RoleState, racerRadius: number): void {
  r.role.fill(ROLE_RACER);
  r.morphing.fill(0);
  r.body.fill(0);
  r.radius.fill(racerRadius);
  r.morphProgress.fill(0);
  r.morphStall.fill(0);
  r.contactBlocked.fill(0);
  r.roleChangeStep.fill(NO_STEP);
  r.passUntil.fill(0);
  r.passFrom.fill(0);
  r.epStart.fill(NO_STEP);
  r.epLast.fill(NO_STEP);
  r.epProgress.fill(0);
  r.blockedSince.fill(NO_STEP);
  r.unresolvedTicks.fill(0);
  r.encState.fill(0);
  r.emergCount.fill(0);
  r.passKind.fill(0);
  r.stationX.fill(0);
  r.stationY.fill(0);
  r.blockers.fill(0);
  r.morphingCount.fill(0);
  r.morphAccepted.fill(0);
  r.morphCompleted.fill(0);
  r.morphFailed.fill(0);
  r.holdAccepted.fill(0);
  r.holdExpired.fill(0);
  r.morphRejected.fill(0);
  r.holdRejected.fill(0);
  r.bodies = 0;
  r.contactDiscarded = 0;
  r.contactBackoffs = 0;
  r.contactSeparations = 0;
  r.contactUnresolved = 0;
  r.maxUnresolvedTicks = 0;
  r.maxResidual = 0;
  r.keepOutProjections = 0;
  r.keepOutFallbacks = 0;
  r.passGrants = 0;
  r.maxBlockedTicks = 0;
  r.encActive = 0;
  r.emergencyGrants = 0;
  r.emergencyDenied = 0;
  r.emergencyReanchors = 0;
  r.encEscapes = 0;
  r.normalSuperseded = 0;
  r.normalDue.fill(0);
  r.normalDueCount = 0;
  r.version++;
  // A restarted match numbers its commands from 1 again: no stale confirmations.
  r.cmdSeq.fill(0);
  r.cmdTeam.fill(0);
  r.cmdKind.fill(0);
  r.cmdTick.fill(0);
  r.cmdRequested.fill(0);
  r.cmdAccepted.fill(0);
  r.cmdRejected.fill(0);
  r.cmdWritten = 0;
  r.corrX.fill(0);
  r.corrY.fill(0);
  r.corrMark.fill(0);
  r.growMark.fill(0);
  r.avoidX.fill(0);
  r.avoidY.fill(0);
}
