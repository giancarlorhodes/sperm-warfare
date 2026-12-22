import { describe, expect, it } from 'vitest';
import { RENDER } from '../../src/config/render';
import { tailCenterline, tailHalfWidth, tailLateral } from '../../src/render/flagellum';

const shape = RENDER.flagellum;
const n = shape.segments;
const L = 100;

function centerline(phase: number, curl: number) {
  const x = new Float64Array(n + 1);
  const y = new Float64Array(n + 1);
  tailCenterline(phase, curl, L, shape, x, y);
  return { x, y };
}

describe('traveling-wave flagellum', () => {
  it('stays attached to the head at the base for every phase and curl', () => {
    for (let p = 0; p < 1; p += 0.05) {
      for (const c of [-1, 0, 1]) {
        const { x, y } = centerline(p, c);
        expect(x[0]).toBe(0);
        expect(y[0]).toBe(0);
        // The first segment leaves the base gently (low amplitude near the head).
        expect(Math.abs(y[1])).toBeLessThan(L * 0.02);
      }
    }
  });

  it('is periodic in phase, so the last frame flows into the first', () => {
    const a = centerline(0, 0.5);
    const b = centerline(1, 0.5);
    for (let k = 0; k <= n; k++) {
      expect(b.y[k]).toBeCloseTo(a.y[k], 9);
      expect(b.x[k]).toBeCloseTo(a.x[k], 9);
    }
  });

  it('grows in amplitude from the head toward the tip', () => {
    const maxAbs = (s: number) => {
      let m = 0;
      for (let p = 0; p < 1; p += 0.01) m = Math.max(m, Math.abs(tailLateral(s, p, 0, shape)));
      return m;
    };
    expect(maxAbs(0.25)).toBeLessThan(maxAbs(0.5));
    expect(maxAbs(0.5)).toBeLessThan(maxAbs(1));
    expect(maxAbs(1)).toBeCloseTo(shape.amplitude, 2);
  });

  it('travels from the head toward the tip as the phase advances', () => {
    // Track the first lateral peak after the base: it moves to larger s as phase grows.
    const peakAt = (phase: number) => {
      let bestS = 0;
      let best = -Infinity;
      for (let s = 0.01; s <= 0.95; s += 0.001) {
        const v =
          tailLateral(s, phase, 0, shape) /
          (s * (shape.envelopeBase + (1 - shape.envelopeBase) * s));
        if (v > best) {
          best = v;
          bestS = s;
        }
      }
      return bestS;
    };
    expect(peakAt(0.1)).toBeGreaterThan(peakAt(0));
    expect(peakAt(0.2)).toBeGreaterThan(peakAt(0.1));
  });

  it('keeps its length as it bends (no stretching)', () => {
    for (const [p, c] of [
      [0, 0],
      [0.3, 1],
      [0.7, -1],
    ]) {
      const { x, y } = centerline(p, c);
      let len = 0;
      for (let k = 1; k <= n; k++) len += Math.hypot(x[k] - x[k - 1], y[k] - y[k - 1]);
      expect(Math.abs(len - L) / L).toBeLessThan(0.01);
      expect(x[n]).toBeLessThan(-0.8 * L); // still trails behind the head
    }
  });

  it('bends toward the curl side, symmetrically for left and right', () => {
    const left = centerline(0.25, -1);
    const right = centerline(0.75, 1); // half a cycle later = mirrored wave
    for (let k = 0; k <= n; k++) expect(right.y[k]).toBeCloseTo(-left.y[k], 9);
    let sum = 0;
    for (let k = 0; k <= n; k++) sum += centerline(0.4, 1).y[k] - centerline(0.4, 0).y[k];
    expect(sum).toBeGreaterThan(0);
  });

  it('tapers from base to tip', () => {
    const base = tailHalfWidth(0, 4, 1);
    const mid = tailHalfWidth(0.5, 4, 1);
    const tip = tailHalfWidth(1, 4, 1);
    expect(base).toBeGreaterThan(mid);
    expect(mid).toBeGreaterThan(tip);
    expect(tip).toBe(0.5);
  });
});
