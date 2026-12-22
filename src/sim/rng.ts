/**
 * Seeded, deterministic pseudo-random generator (sfc32, seeded via splitmix32).
 *
 * The simulation must never use Math.random: identical seeds and commands must
 * reproduce identical matches. State lives in a small Uint32Array so the
 * generator is allocation-free per call and trivially serialisable/transferable.
 */
export type Rng = Uint32Array;

/** splitmix32 step: spreads a 32-bit seed into well-mixed state words. */
function splitmix32(x: number): number {
  x = (x + 0x9e3779b9) | 0;
  let z = x;
  z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
  z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
  return (z ^ (z >>> 16)) >>> 0;
}

export function createRng(seed: number): Rng {
  const s = new Uint32Array(4);
  let x = seed >>> 0;
  for (let i = 0; i < 4; i++) {
    x = (x + 0x9e3779b9) >>> 0;
    s[i] = splitmix32(x);
  }
  // Discard early outputs so nearby seeds diverge quickly.
  for (let i = 0; i < 12; i++) nextU32(s);
  return s;
}

/** Next unsigned 32-bit integer. */
export function nextU32(s: Rng): number {
  const a = s[0],
    b = s[1],
    c = s[2],
    d = s[3];
  const t = (((a + b) | 0) + d) | 0;
  s[3] = (d + 1) | 0;
  s[0] = b ^ (b >>> 9);
  s[1] = (c + (c << 3)) | 0;
  s[2] = ((c << 21) | (c >>> 11)) + t;
  return t >>> 0;
}

/** Float in [0, 1). */
export function nextFloat(s: Rng): number {
  return nextU32(s) / 4294967296;
}

/** Float in [min, max). */
export function range(s: Rng, min: number, max: number): number {
  return min + (max - min) * nextFloat(s);
}

/** Copy of the generator state, for snapshots and replays. */
export function cloneRng(s: Rng): Rng {
  return new Uint32Array(s);
}
