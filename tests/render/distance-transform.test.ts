import { describe, expect, it } from 'vitest';
import { distanceTransform, rampColor } from '../../src/render/distance-transform';
import { createRng, nextFloat } from '../../src/sim/rng';

describe('distance transform (startup texture bake)', () => {
  it('matches brute force on random binary images', () => {
    const rng = createRng(5);
    for (const [w, h] of [
      [17, 11],
      [40, 23],
      [1, 9],
    ]) {
      const target = new Uint8Array(w * h);
      for (let i = 0; i < target.length; i++) target[i] = nextFloat(rng) < 0.08 ? 1 : 0;
      target[0] = 1;
      const d = distanceTransform(target, w, h);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          let best = Infinity;
          for (let j = 0; j < h; j++) {
            for (let i = 0; i < w; i++) {
              if (target[j * w + i]) best = Math.min(best, Math.hypot(i - x, j - y));
            }
          }
          expect(d[y * w + x]).toBeCloseTo(best, 4);
        }
      }
    }
  });

  it('interpolates colour ramps and clamps at both ends', () => {
    const stops = [
      [0, 0, 0, 0],
      [10, 100, 200, 50],
    ] as const;
    const out = new Float64Array(3);
    rampColor(stops, 5, out);
    expect(Array.from(out)).toEqual([50, 100, 25]);
    rampColor(stops, -1, out);
    expect(Array.from(out)).toEqual([0, 0, 0]);
    rampColor(stops, 99, out);
    expect(Array.from(out)).toEqual([100, 200, 50]);
  });
});
