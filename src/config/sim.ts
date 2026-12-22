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
} as const;
