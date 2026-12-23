/**
 * Demonstration mode settings (app layer; never read by the simulation).
 * Lifecycle thresholds are in SIMULATED time, so they respect pause and
 * playback speed.
 */
export const DEMO = {
  /** Restart automatically after each demonstration cycle. */
  autoRestart: true,
  /** Fraction of the total population that must have arrived to end a cycle. */
  arrivalThreshold: 0.9,
  /** A cycle also ends after this many simulated seconds. */
  maxSeconds: 90,
  /** Observation period (simulated seconds) between the end of a cycle and the restart. */
  observeSeconds: 6,
} as const;

/** Supported playback speeds (simulated seconds per real second). */
export const PLAYBACK_SPEEDS = [0.25, 0.5, 1, 2] as const;
export type PlaybackSpeed = (typeof PLAYBACK_SPEEDS)[number];
export const DEFAULT_SPEED: PlaybackSpeed = 1;

/** Largest supported seed (seeds are unsigned 32-bit integers). */
export const MAX_SEED = 0xffffffff;

/** Next seed for automatic restarts: current + 1, wrapping to 0 after MAX_SEED. */
export function nextSeed(seed: number): number {
  return ((seed >>> 0) + 1) >>> 0;
}
