import { describe, expect, it } from 'vitest';
import { buildMatchConfig } from '../../src/config';
import { PLAYBACK_SPEEDS } from '../../src/config/demo';
import { FixedStepClock } from '../../src/loop/clock';
import { createMatch, hashArrival, hashWorld, step } from '../../src/sim';

const opts = { tickMs: 1000 / 30, maxCatchUpTicks: 4, maxFrameDeltaMs: 250 };

/** Runs `frames` frames of `frameMs` and returns the total ticks produced. */
function ticksFor(speed: number, frames: number, frameMs: number): number {
  const c = new FixedStepClock(opts);
  c.speed = speed;
  let n = 0;
  for (let f = 0; f <= frames; f++) n += c.advance(f * frameMs).ticks;
  return n;
}

describe('playback speed', () => {
  it.each(PLAYBACK_SPEEDS.map((s) => [s]))(
    'consumes %s x 30 fixed ticks per real second at 60 fps',
    (speed) => {
      const ticks = ticksFor(speed, 600, 1000 / 60); // 10 real seconds
      expect(Math.abs(ticks - speed * 300)).toBeLessThanOrEqual(1);
    },
  );

  it('keeps the catch-up cap proportional to speed (2x on a 30 fps display does not drop ticks)', () => {
    const c = new FixedStepClock(opts);
    c.speed = 2;
    c.advance(0);
    let dropped = 0;
    for (let f = 1; f <= 30; f++) dropped += c.advance(f * (1000 / 15)).dropped; // 15 fps
    expect(dropped).toBe(0);
  });

  it('rejects invalid speeds', () => {
    const c = new FixedStepClock(opts);
    expect(() => (c.speed = 0)).toThrow();
    expect(() => (c.speed = Number.NaN)).toThrow();
    expect(() => (c.speed = -1)).toThrow();
  });

  it('gives identical simulation results for the same tick count at every speed', () => {
    const config = buildMatchConfig('small', 'fixed', { perTeam: 120 });
    const target = 450; // includes the first arrivals and orbits
    const results = PLAYBACK_SPEEDS.map((speed) => {
      const w = createMatch(config, 77);
      const c = new FixedStepClock(opts);
      c.speed = speed;
      let t = 0;
      // Irregular frame times, as in a browser.
      for (let f = 0; w.tick < target; f++) {
        t += 7 + ((f * 13) % 23);
        const r = c.advance(t);
        for (let k = 0; k < r.ticks && w.tick < target; k++) step(w);
      }
      return [hashWorld(w), hashArrival(w)];
    });
    for (const r of results) expect(r).toEqual(results[0]);
  });
});

describe('clock reset and pause', () => {
  it('reset discards the partial tick and frame history', () => {
    const c = new FixedStepClock(opts);
    c.advance(0);
    c.advance(50); // 1.5 ticks -> alpha 0.5
    c.reset();
    const r = c.advance(10_000);
    expect(r.ticks).toBe(0);
    expect(r.alpha).toBe(0);
  });

  it('reset clears the dropped-tick total (statistics restart with the match)', () => {
    const c = new FixedStepClock(opts);
    c.advance(0);
    c.advance(240); // 7 ticks due, cap 4 -> 3 dropped
    expect(c.droppedTotal).toBe(3);
    c.reset();
    expect(c.droppedTotal).toBe(0);
  });

  it('produces no ticks while paused and no catch-up burst after resuming', () => {
    const c = new FixedStepClock(opts);
    c.advance(0);
    c.pause();
    for (let t = 100; t <= 60_000; t += 100) expect(c.advance(t).ticks).toBe(0);
    c.resume(60_000);
    const r = c.advance(60_000 + 1000 / 30);
    expect(r.ticks).toBe(1);
    expect(r.dropped).toBe(0);
    expect(c.droppedTotal).toBe(0);
  });
});
