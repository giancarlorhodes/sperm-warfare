/**
 * Racer body dimensions at scale 1.0 (world units). Movement and steering
 * parameters are added in Phase 1B.2.
 */
export const RACER = {
  /** Total visual length, head tip to tail tip. */
  length: 36,
  /** Head length along the body axis. */
  headLength: 9,
  /** Head width. */
  headWidth: 6,
  /** Collision/clearance radius around the head centre. */
  radius: 5,
} as const;

export type RacerConfig = { readonly [K in keyof typeof RACER]: number };
