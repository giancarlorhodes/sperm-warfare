/** Rendering settings. Tunable values live here, not in src/render. */
export const RENDER = {
  /** Cap on devicePixelRatio. HiDPI fill-rate is the first GPU bottleneck for glowing swarms. */
  maxResolution: 1.5,
  /** Deep microscopic background. */
  background: 0x03060c,
  /** Fraction of the viewport the arena occupies when fitted. */
  arenaFitMargin: 0.92,
  arenaBorderColor: 0x1d4a5c,
  arenaFillColor: 0x050b14,
  vignetteColor: 'rgba(20, 70, 90, 0.35)',
} as const;
