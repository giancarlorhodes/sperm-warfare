/**
 * Racer parameters at scale 1.0 (world units, seconds, radians).
 * Keys listed in RACER_SCALED_KEYS are multiplied by racerScale in 'scaled'
 * sizing; everything else (speeds, turn rates, weights) is scale-independent.
 */
export const RACER = {
  // Body
  /** Total visual length, head tip to tail tip. */
  length: 36,
  /** Head length along the body axis. */
  headLength: 9,
  /** Head width. */
  headWidth: 6,
  /** Collision/clearance radius around the head centre. */
  radius: 5,

  // Speed (world units per second) and acceleration (units per second squared)
  speedMin: 95,
  speedMax: 135,
  accel: 140,
  decel: 220,
  /** Fraction of max speed kept during a hard turn (slows to turn, like a real swimmer). */
  turnSpeedFactor: 0.55,

  // Turning (radians per second), sampled per unit
  turnRateMin: 2.2,
  turnRateMax: 3.2,

  // Wander: smooth seeded lateral variation, as a fraction of the seek direction
  wanderMin: 0.2,
  wanderMax: 0.5,
  /** Ticks between wander noise control points (45 ticks = 1.5 s). */
  wanderPeriodTicks: 45,

  // Separation
  separationRadius: 15,
  separationStrength: 1.4,
  /** Max neighbours used for separation steering (approximation; see architecture.md). */
  separationNeighborCap: 12,
  /** Max candidates scanned for separation (approximation; see architecture.md). */
  separationCandidateCap: 64,
  /** Positional push per tick for genuine body overlap (fraction of the overlap depth). */
  overlapPush: 0.25,

  // Obstacle and boundary avoidance
  avoidRange: 70,
  avoidStrength: 2.4,
  /** Weight of the slide-along-the-surface component relative to the radial push. */
  avoidTangent: 1.2,
  boundaryMargin: 60,
  boundaryStrength: 2,

  // Navigation
  /** Distance to a waypoint slot at which the unit moves on to the next waypoint. */
  waypointAcceptRadius: 60,
} as const;

/** Keys scaled by racerScale in 'scaled' sizing (body size and interaction radii). */
export const RACER_SCALED_KEYS = [
  'length',
  'headLength',
  'headWidth',
  'radius',
  'separationRadius',
] as const satisfies readonly (keyof typeof RACER)[];

export type RacerConfig = { readonly [K in keyof typeof RACER]: number };
