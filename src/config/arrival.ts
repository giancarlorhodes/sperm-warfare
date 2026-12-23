/**
 * Demonstration arrival zone around the egg (Phase 1B.4).
 *
 * This is NOT a victory condition. A swimming Racer that reaches the outer
 * edge of the zone,
 *
 *   arrivalRadius = egg.membraneRadius + orbitBands * bandSpacing,
 *
 * joins one of the orbit bands around the egg (ORBITING), or is ABSORBED when
 * its team's share of every band is full. Competitive rules (Phase 1C: a
 * living Racer touching the membrane) are a separate check and must not reuse
 * this radius.
 */
export const ARRIVAL = {
  /** Number of concentric orbit bands between the membrane and the zone edge. */
  orbitBands: 4,
  /** Radial distance between band centre lines (world units). */
  bandSpacing: 18,
  /**
   * Arc length reserved per orbiting Racer (world units, multiplied by
   * racerScale). Band capacity = floor(circumference / slotSpacing), split
   * evenly between the two teams.
   */
  slotSpacing: 15,
  /** Tangential orbit speed at full ramp (world units per second). */
  orbitSpeed: 85,
  /** Per-unit orbit speed variation (fraction, +/-). */
  speedVariation: 0.3,
  /** Per-unit fixed radial offset inside the band (fraction of bandSpacing, +/-). */
  radialJitter: 0.32,
  /** Slow radial wobble amplitude (fraction of bandSpacing). */
  wobbleAmplitude: 0.22,
  /** Ticks between wobble noise control points (60 ticks = 2 s). */
  wobblePeriodTicks: 60,
  /** Fraction of the remaining radial gap closed per tick while settling into a band. */
  approachRate: 0.07,
  /** Ticks over which the orbit speed ramps up after entry (no sudden turn). */
  rampTicks: 36,
} as const;

export type ArrivalConfig = { readonly [K in keyof typeof ARRIVAL]: number };
