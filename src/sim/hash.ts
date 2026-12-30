/**
 * Hashing utilities.
 * - fnv1a: state hash used by determinism tests (bit-exact typed-array contents).
 * - hash32: integer mixing for stateless per-unit / per-tick noise.
 */

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

/** Continue an FNV-1a hash over the raw bytes of a typed array. */
export function fnv1a(
  data:
    Float32Array | Float64Array | Int32Array | Int16Array | Uint32Array | Uint16Array | Uint8Array,
  h: number = FNV_OFFSET,
): number {
  const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, FNV_PRIME);
  }
  return h >>> 0;
}

/** Continue an FNV-1a hash over a 32-bit integer. */
export function fnv1aU32(value: number, h: number = FNV_OFFSET): number {
  for (let shift = 0; shift < 32; shift += 8) {
    h ^= (value >>> shift) & 0xff;
    h = Math.imul(h, FNV_PRIME);
  }
  return h >>> 0;
}

export const FNV_OFFSET_BASIS = FNV_OFFSET;

/** Fast 32-bit integer mix (lowbias32). Deterministic in every JS engine. */
export function hash32(x: number): number {
  x = x >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d);
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b);
  x ^= x >>> 16;
  return x >>> 0;
}
