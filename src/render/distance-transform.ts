/**
 * Exact Euclidean distance transform of a binary image (Felzenszwalb &
 * Huttenlocher), O(pixels). Used ONLY at startup to bake obstacle shading
 * textures, so tissue shading follows the true outline without seams.
 * Rendering only: the simulation still collides against the exact circles.
 *
 * Pure: no Pixi, no DOM.
 */

const INF = 1e20;

/** 1-D squared distance transform of f (length n) into d. Scratch arrays must have length >= n (+1 for z). */
function edt1d(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array): void {
  let k = 0;
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const dq = q - v[k];
    d[q] = dq * dq + f[v[k]];
  }
}

/**
 * For every pixel, the distance (in pixels) to the nearest pixel where
 * `target[p]` is true. Pixels that are themselves targets get 0.
 */
export function distanceTransform(target: Uint8Array, width: number, height: number): Float32Array {
  const n = Math.max(width, height);
  const f = new Float64Array(n);
  const d = new Float64Array(n);
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  const grid = new Float64Array(width * height);
  for (let i = 0; i < grid.length; i++) grid[i] = target[i] ? 0 : INF;
  // Columns, then rows.
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) f[y] = grid[y * width + x];
    edt1d(f, height, d, v, z);
    for (let y = 0; y < height; y++) grid[y * width + x] = d[y];
  }
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) f[x] = grid[row + x];
    edt1d(f, width, d, v, z);
    for (let x = 0; x < width; x++) out[row + x] = Math.sqrt(d[x]);
  }
  return out;
}

/**
 * Piecewise-linear colour ramp lookup: stops are [position, r, g, b] sorted
 * by position. Writes r, g, b into out.
 */
export function rampColor(
  stops: readonly (readonly [number, number, number, number])[],
  t: number,
  out: Float64Array,
): void {
  if (t <= stops[0][0]) {
    out[0] = stops[0][1];
    out[1] = stops[0][2];
    out[2] = stops[0][3];
    return;
  }
  for (let i = 1; i < stops.length; i++) {
    const b = stops[i];
    if (t <= b[0]) {
      const a = stops[i - 1];
      const u = (t - a[0]) / (b[0] - a[0]);
      out[0] = a[1] + (b[1] - a[1]) * u;
      out[1] = a[2] + (b[2] - a[2]) * u;
      out[2] = a[3] + (b[3] - a[3]) * u;
      return;
    }
  }
  const last = stops[stops.length - 1];
  out[0] = last[1];
  out[1] = last[2];
  out[2] = last[3];
}
