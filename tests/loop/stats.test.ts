import { describe, expect, it } from 'vitest';
import { RollingStats } from '../../src/loop/stats';

describe('RollingStats', () => {
  it('returns zeros when empty', () => {
    const s = new RollingStats(8);
    expect(s.mean()).toBe(0);
    expect(s.percentile(95)).toBe(0);
  });

  it('computes mean and nearest-rank percentiles', () => {
    const s = new RollingStats(100);
    for (let v = 100; v >= 1; v--) s.push(v); // unsorted input
    expect(s.mean()).toBe(50.5);
    expect(s.percentile(50)).toBe(50);
    expect(s.percentile(95)).toBe(95);
    expect(s.percentile(100)).toBe(100);
    expect(s.percentile(0)).toBe(1);
  });

  it('keeps only the most recent window of samples', () => {
    const s = new RollingStats(4);
    for (let v = 1; v <= 6; v++) s.push(v);
    expect(s.count).toBe(4);
    expect(s.mean()).toBe(4.5); // 3, 4, 5, 6
    expect(s.percentile(100)).toBe(6);
  });

  it('clears', () => {
    const s = new RollingStats(4);
    s.push(3);
    s.clear();
    expect(s.count).toBe(0);
    expect(s.mean()).toBe(0);
  });
});
