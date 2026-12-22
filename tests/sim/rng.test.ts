import { describe, expect, it } from 'vitest';
import { cloneRng, createRng, nextFloat, nextU32, range } from '../../src/sim/rng';

function take(seed: number, n: number): number[] {
  const rng = createRng(seed);
  return Array.from({ length: n }, () => nextU32(rng));
}

describe('seeded rng', () => {
  it('produces an identical sequence for the same seed', () => {
    expect(take(12345, 1000)).toEqual(take(12345, 1000));
  });

  it('produces different sequences for different (even adjacent) seeds', () => {
    const a = take(1, 64);
    const b = take(2, 64);
    const matches = a.filter((v, i) => v === b[i]).length;
    expect(matches).toBe(0);
  });

  it('is pinned to known output so accidental algorithm changes are caught', () => {
    // If this fails, saved replays and seeded tests are no longer reproducible.
    expect(take(42, 4)).toMatchInlineSnapshot(`
      [
        3711563374,
        607109502,
        2984771995,
        3468446784,
      ]
    `);
  });

  it('keeps floats in [0, 1) and range() within bounds', () => {
    const rng = createRng(7);
    for (let i = 0; i < 100_000; i++) {
      const f = nextFloat(rng);
      expect(f >= 0 && f < 1).toBe(true);
      const r = range(rng, -5, 5);
      expect(r >= -5 && r < 5).toBe(true);
    }
  });

  it('is roughly uniform', () => {
    const rng = createRng(99);
    const buckets = new Array<number>(10).fill(0);
    const n = 100_000;
    for (let i = 0; i < n; i++) buckets[Math.floor(nextFloat(rng) * 10)]++;
    for (const count of buckets) expect(Math.abs(count - n / 10)).toBeLessThan(n * 0.01);
  });

  it('clones state so a snapshot replays the same future', () => {
    const rng = createRng(5);
    for (let i = 0; i < 10; i++) nextU32(rng);
    const snap = cloneRng(rng);
    const a = Array.from({ length: 20 }, () => nextU32(rng));
    const b = Array.from({ length: 20 }, () => nextU32(snap));
    expect(a).toEqual(b);
  });
});
