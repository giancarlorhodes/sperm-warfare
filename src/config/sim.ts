/** Simulation timing and infrastructure settings. */
export const SIM = {
  /** Fixed simulation rate (ticks per simulated second). */
  tickRate: 30,
  /** Seed used when none is supplied. */
  defaultSeed: 20261221,
  /**
   * Maximum attempts to place one spawn sample clear of obstacles before the
   * configuration is reported as invalid.
   */
  spawnAttempts: 32,
  /**
   * Collision push-out passes per unit per tick. If a unit is still inside
   * geometry afterwards it returns to its last valid position (counted in
   * stats.collisionFallbacks).
   */
  collisionIterations: 4,
} as const;

/**
 * Slide-tangent near-tie interval (A.1.3 Stage 5, tie2): |t . direction| below
 * this is treated as a tie and resolved by the team's canonical rotation sense
 * (src/sim/tangent.ts). A correctness constant for mirror fairness, not tuning.
 */
export const TANGENT_TIE_EPSILON = 1e-6;

/** Real-time loop settings (app layer; not part of the deterministic simulation). */
export const LOOP = {
  /** Maximum simulation ticks run in one rendered frame; extra backlog is dropped. */
  maxCatchUpTicks: 4,
  /** Frame deltas longer than this (ms) are clamped (e.g. after a debugger pause). */
  maxFrameDeltaMs: 250,
  /** Rolling window (ticks) for tick-time statistics. */
  statsWindow: 120,
  /** HUD refresh rate (Hz). */
  hudUpdateHz: 4,
} as const;
