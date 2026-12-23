/**
 * Polynomial (Taylor) cos/sin for the small per-tick angles used by the
 * simulation (turn limits, orbit steps). Pure arithmetic, so results are
 * bit-identical in every JS engine and the simulation never calls Math.cos/sin.
 */

/** cos(theta) by Taylor series; accurate to ~1e-9 for the small per-tick angles used. */
export function polyCos(t: number): number {
  const t2 = t * t;
  return 1 - t2 / 2 + (t2 * t2) / 24 - (t2 * t2 * t2) / 720;
}

/** sin(theta) by Taylor series; accurate to ~1e-11 for the small per-tick angles used. */
export function polySin(t: number): number {
  const t2 = t * t;
  return t - (t * t2) / 6 + (t * t2 * t2) / 120;
}
