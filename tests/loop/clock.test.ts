import { describe, expect, it } from 'vitest';
import { FixedStepClock } from '../../src/loop/clock';

const opts = { tickMs: 1000 / 30, maxCatchUpTicks: 4, maxFrameDeltaMs: 250 };

describe('FixedStepClock', () => {
  it('runs no ticks on the first frame', () => {
    const c = new FixedStepClock(opts);
    expect(c.advance(1000).ticks).toBe(0);
  });

  it('produces 30 ticks per second of steady 60 fps frames', () => {
    const c = new FixedStepClock(opts);
    let ticks = 0;
    for (let f = 0; f <= 60; f++) {
      const r = c.advance(f * (1000 / 60));
      ticks += r.ticks;
      expect(r.alpha).toBeGreaterThanOrEqual(0);
      expect(r.alpha).toBeLessThan(1);
    }
    expect(Math.abs(ticks - 30)).toBeLessThanOrEqual(1);
  });

  it('reports the interpolation alpha as the leftover fraction of a tick', () => {
    const c = new FixedStepClock(opts);
    c.advance(0);
    const r = c.advance(50); // 1.5 ticks
    expect(r.ticks).toBe(1);
    expect(r.alpha).toBeCloseTo(0.5, 9);
  });

  it('clamps long frames and caps catch-up, counting dropped ticks', () => {
    const c = new FixedStepClock(opts);
    c.advance(0);
    const r = c.advance(10_000); // clamped to 250 ms = 7.5 ticks
    expect(r.ticks).toBe(4);
    expect(r.dropped).toBe(3);
    expect(c.droppedTotal).toBe(3);
  });

  it('ignores negative time steps', () => {
    const c = new FixedStepClock(opts);
    c.advance(1000);
    expect(c.advance(900).ticks).toBe(0);
  });

  it('does not catch up time spent paused (hidden tab)', () => {
    const c = new FixedStepClock(opts);
    c.advance(0);
    c.pause();
    expect(c.paused).toBe(true);
    expect(c.advance(5000).ticks).toBe(0);
    c.resume(60_000);
    expect(c.paused).toBe(false);
    const r = c.advance(60_000 + 40);
    expect(r.ticks).toBe(1);
    expect(r.dropped).toBe(0);
  });
});
