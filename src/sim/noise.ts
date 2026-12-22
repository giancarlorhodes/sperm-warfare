/**
 * Stateless deterministic noise. Values depend only on (key, input), not on
 * call order, so results are independent of unit iteration order and mirror
 * partners (which share a noise key) get identical values.
 */
import { hash32 } from './hash';

/** Maps a 32-bit hash to [-1, 1]. */
export function hashSigned(h: number): number {
  return (h >>> 0) / 2147483647.5 - 1;
}

/** Smooth 1-D value noise in [-1, 1]: hashed control points at integers, smoothstep between. */
export function valueNoise1D(key: number, t: number): number {
  const k0 = Math.floor(t);
  const f = t - k0;
  const a = hashSigned(hash32((key ^ hash32(k0 >>> 0)) >>> 0));
  const b = hashSigned(hash32((key ^ hash32((k0 + 1) >>> 0)) >>> 0));
  const s = f * f * (3 - 2 * f);
  return a + (b - a) * s;
}

/** Mixes three integers into one 32-bit hash. */
export function hash3(a: number, b: number, c: number): number {
  return hash32(
    (Math.imul(a | 0, 0x9e3779b1) ^ Math.imul(b | 0, 0x85ebca77) ^ Math.imul(c | 0, 0xc2b2ae3d)) >>>
      0,
  );
}
