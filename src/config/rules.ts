/**
 * Match rules: which policies the (shared) simulation engine applies.
 *
 * - Simulation mode (Phase 1B.4 demonstration): demo arrival (orbit bands and
 *   absorption), no commands.
 * - Player match (Phase 1C.1): competitive membrane contact decides the
 *   result, commands are accepted. No orbit processing.
 *
 * Movement physics, steering, collision and the grid are identical in both.
 */
export type ArrivalPolicy = 'demo' | 'competitive';

export interface MatchRules {
  readonly arrival: ArrivalPolicy;
  /** Whether step() accepts commands (rejected and counted otherwise). */
  readonly commands: boolean;
  /** Competitive only: the match ends in a draw after this many simulated seconds. */
  readonly timeLimitSeconds: number;
}

export const SIM_RULES: MatchRules = {
  arrival: 'demo',
  commands: false,
  timeLimitSeconds: 300,
};

export const MATCH_RULES: MatchRules = {
  arrival: 'competitive',
  commands: true,
  timeLimitSeconds: 300,
};

/** Move orders: formation slots, completion, stuck detection (world units, ticks, seconds). */
export const ORDERS = {
  /** Preallocated command groups (one per Move command still in progress). */
  maxGroups: 64,
  /** Spacing between neighbouring formation slots (scaled by racerScale). */
  formationSpacing: 16,
  /** Per-unit slot offset jitter, as a fraction of the offset (organic look). */
  slotJitter: 0.3,
  /** Extra clearance beyond the body radius required for a destination or slot. */
  slotClearance: 10,
  /** A unit within this distance of its slot has completed its order. */
  arriveTolerance: 12,
  /**
   * Passing the slot's plane completes the order only within
   * max(settleTolerances * arriveTolerance, group settle radius) of the slot.
   */
  settleTolerances: 3,
  /**
   * Anti-circling: slow down only if the slot lies within
   * turnCircleFactor * turning radius AND more than circleAngleDeg off-heading.
   */
  turnCircleFactor: 2,
  circleAngleCos: 0.7071,
  /** Stuck detection: progress is sampled once per window. */
  stuckWindowTicks: 90,
  /** Minimum progress towards the slot per window. */
  stuckMinProgress: 12,
  /**
   * A unit that stalls (a stuck window without progress) counts as COMPLETED
   * ("settled": as close as the crowd allows) only within this distance of
   * its slot. Deliberately independent of the group settle radius, which
   * grows with sqrt(group size) and only applies after passing the plane.
   */
  settledTolerance: 36,
  /** Consecutive windows without progress before the unit is declared stuck. */
  stuckWindows: 2,
  /** An order that has not completed after this long times out. */
  orderTimeoutSeconds: 30,
  /** Extra clearance required for a resumed unit's line of sight to a lane waypoint. */
  resumeSightMargin: 6,
  /**
   * Recovery crease mouths: from each crease corner, step outward along the
   * crease bisector by this much until the point can see a lane waypoint...
   */
  creaseStep: 20,
  /** ...giving up after this distance. */
  creaseReach: 480,
} as const;

export type OrdersConfig = { readonly [K in keyof typeof ORDERS]: number };
