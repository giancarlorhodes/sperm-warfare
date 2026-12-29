import { describe, expect, it } from 'vitest';
import { buildMatchConfig, MATCH_RULES } from '../../src/config';
import { PLAYBACK_SPEEDS } from '../../src/config/demo';
import { FixedStepClock } from '../../src/loop/clock';
import {
  CMD_MOVE,
  createMatch,
  hashArrival,
  hashOrders,
  hashWorld,
  step,
  TEAM_BLUE,
  type Command,
} from '../../src/sim';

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
    const config = buildMatchConfig('reference', 'fixed', { perTeam: 120 });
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

/**
 * A fractional tick can fall just short of a boundary. Check represented time.
 */
describe('precision playback at 0.25x', () => {
  const tickMs = opts.tickMs;
  interface Run {
    clock: FixedStepClock;
    ticks: number;
    dropped: number;
    alpha: number;
    t: number;
    /** Exact simulated ms the clock should represent. */
    simMs: number;
  }
  const start = (speed = 0.25): Run => {
    const clock = new FixedStepClock(opts);
    clock.speed = speed;
    clock.advance(0);
    return { clock, ticks: 0, dropped: 0, alpha: 0, t: 0, simMs: 0 };
  };
  /** Advances `seconds` of real time in frames cycling through `frames` (ms). */
  const run = (r: Run, frames: readonly number[], seconds: number): Run => {
    const end = r.t + seconds * 1000;
    for (let k = 0; r.t < end - 1e-9; k++) {
      const d = Math.min(frames[k % frames.length], end - r.t);
      r.t += d;
      const a = r.clock.advance(r.t);
      if (!r.clock.paused) r.simMs += d * r.clock.speed;
      r.ticks += a.ticks;
      r.dropped += a.dropped;
      r.alpha = a.alpha;
    }
    return r;
  };
  const represented = (r: Run) => (r.ticks + r.alpha) * tickMs;
  const errMs = (r: Run) => Math.abs(represented(r) - r.simMs);

  const FRAMES: [string, number[]][] = [
    ['10 ms', [10]],
    ['16 ms', [16]],
    ['20 ms', [20]],
    ['50 ms', [50]],
    ['100 ms', [100]],
    ['uneven', [7, 23, 16, 41, 3]],
    ['250 ms (max delta)', [250]],
  ];

  it.each(FRAMES)(
    '%s frames: represented time matches elapsed x 0.25 at 10 s and 600 s, with no dropped ticks',
    (_, frames) => {
      const r = start();
      for (const [seconds, expectedTicks] of [
        [10, 75],
        [590, 4500], // cumulative 600 s
      ] as const) {
        run(r, frames, seconds);
        expect(errMs(r)).toBeLessThan(1e-6);
        expect(r.dropped).toBe(0);
        expect(r.alpha).toBeGreaterThanOrEqual(0);
        expect(r.alpha).toBeLessThanOrEqual(1 + 1e-9);
        // These checkpoints fall exactly on a tick boundary (75 and 4,500 ticks). The
        // boundary may complete on the next frame: then the clock reports one tick
        // fewer with alpha ~1, which represents the same time (not lost time).
        const exact = r.simMs / tickMs;
        expect(Math.round(exact)).toBe(expectedTicks);
        expect([expectedTicks - 1, expectedTicks]).toContain(r.ticks);
        if (r.ticks === expectedTicks - 1) expect(r.alpha).toBeGreaterThan(1 - 1e-9);
      }
    },
  );

  it('accumulates no meaningful drift over an hour (uneven and 16 ms frames)', () => {
    for (const frames of [[7, 23, 16, 41, 3], [16]]) {
      const r = start();
      const errs: number[] = [];
      for (const s of [600, 600, 600, 600, 600, 600]) errs.push(errMs(run(r, frames, s)));
      for (const e of errs) expect(e).toBeLessThan(1e-6);
      expect(r.simMs).toBeCloseTo(900_000, 4);
    }
  });

  it('a speed change keeps the accumulator: 0.25x -> 1x -> 0.25x represents the summed time', () => {
    const r = start();
    run(r, [16], 3.7);
    r.clock.speed = 1;
    run(r, [16], 1.3);
    r.clock.speed = 0.25;
    run(r, [23, 9], 5.05);
    expect(r.simMs).toBeCloseTo(3700 * 0.25 + 1300 + 5050 * 0.25, 6);
    expect(errMs(r)).toBeLessThan(1e-6);
    expect(r.dropped).toBe(0);
  });

  it('pause and resume: no ticks while paused, no catch-up burst, paused time excluded', () => {
    const r = start();
    run(r, [16], 2);
    const before = r.ticks;
    r.clock.pause();
    r.clock.speed = 0.25; // a speed change while paused does not unpause
    expect(r.clock.paused).toBe(true);
    run(r, [16], 30);
    expect(r.ticks).toBe(before);
    r.clock.speed = 0.25;
    r.clock.resume(r.t);
    const resumed = r.clock.advance(r.t + 16);
    r.t += 16;
    r.simMs += 4;
    r.ticks += resumed.ticks;
    r.alpha = resumed.alpha;
    expect(resumed.ticks).toBeLessThanOrEqual(1); // no burst for the 30 s pause
    run(r, [16], 4);
    expect(errMs(r)).toBeLessThan(1e-6);
  });

  it('keeps the base catch-up cap below 1x', () => {
    const c = new FixedStepClock(opts);
    c.speed = 0.25;
    c.advance(0);
    // A 10 s stall is clamped to maxFrameDeltaMs (250 ms) = 1.875 ticks at 0.25x: nothing dropped.
    const a = c.advance(10_000);
    expect(a.dropped).toBe(0);
    expect(a.ticks).toBe(1);
    expect(a.alpha).toBeCloseTo(0.875, 9);
  });
});

describe('determinism across playback speeds with player commands', () => {
  it('commands applied at equal ticks give identical hashes at 0.25x and 1x', () => {
    const config = buildMatchConfig('tactical', 'scaled', { rules: MATCH_RULES });
    const runAt = (speed: number) => {
      const w = createMatch(config, 9);
      const c = new FixedStepClock(opts);
      c.speed = speed;
      let t = 0;
      let seq = 0;
      for (let f = 0; w.tick < 300; f++) {
        t += 5 + ((f * 7) % 19);
        const r = c.advance(t);
        for (let k = 0; k < r.ticks && w.tick < 300; k++) {
          const cmds: Command[] =
            w.tick === 40 || w.tick === 150
              ? [
                  {
                    tick: w.tick,
                    seq: seq++,
                    team: TEAM_BLUE,
                    kind: CMD_MOVE,
                    ids: Int32Array.from({ length: 30 }, (_, i) => i),
                    x: 2000,
                    y: w.tick === 40 ? 1500 : 1300,
                  },
                ]
              : [];
          step(w, cmds);
        }
      }
      return [hashWorld(w), hashOrders(w)];
    };
    expect(runAt(0.25)).toEqual(runAt(1));
  });
});
