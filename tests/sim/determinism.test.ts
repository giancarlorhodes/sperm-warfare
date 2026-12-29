import { describe, expect, it } from 'vitest';
import { buildMatchConfig } from '../../src/config';
import { createMatch, hashWorld, resetMatch, step } from '../../src/sim';
import { FixedStepClock } from '../../src/loop/clock';
import { createRng, range } from '../../src/sim/rng';
import { bottleneckScenario } from '../../bench/scenarios';

const config = buildMatchConfig('reference', 'fixed', { perTeam: 300 });

function hashesEvery(
  world: ReturnType<typeof createMatch>,
  ticks: number,
  every: number,
): number[] {
  const out: number[] = [];
  for (let t = 1; t <= ticks; t++) {
    step(world);
    if (t % every === 0) out.push(hashWorld(world));
  }
  return out;
}

describe('determinism (same runtime and build)', () => {
  it('produces identical state hashes for the same seed', () => {
    const a = hashesEvery(createMatch(config, 77), 300, 50);
    const b = hashesEvery(createMatch(config, 77), 300, 50);
    expect(a).toEqual(b);
    expect(new Set(a).size).toBe(a.length); // state actually changes
  });

  it('is deterministic in the dense bottleneck too', () => {
    const a = hashesEvery(bottleneckScenario(config, 8), 200, 50);
    const b = hashesEvery(bottleneckScenario(config, 8), 200, 50);
    expect(a).toEqual(b);
  });

  it('diverges for a different seed', () => {
    expect(hashesEvery(createMatch(config, 1), 60, 60)).not.toEqual(
      hashesEvery(createMatch(config, 2), 60, 60),
    );
  });

  it('a reset world replays exactly like a fresh one (buffers and stats reused)', () => {
    const reused = createMatch(config, 5);
    for (let t = 0; t < 120; t++) step(reused);
    resetMatch(reused, 9);
    expect(reused.stats.totalCollisionFallbacks).toBe(0);
    expect(reused.stats.arrived.every((v) => v === 0)).toBe(true);
    expect(hashesEvery(reused, 150, 50)).toEqual(hashesEvery(createMatch(config, 9), 150, 50));
  });

  it('does not depend on how ticks are grouped into rendered frames', () => {
    const tickMs = 1000 / config.sim.tickRate;
    const target = 200;
    const opts = { tickMs, maxCatchUpTicks: 1000, maxFrameDeltaMs: 1000 };

    // Steady 60 fps.
    const steady = createMatch(config, 21);
    const c1 = new FixedStepClock(opts);
    for (let now = 0; steady.tick < target; now += 1000 / 60) {
      const { ticks } = c1.advance(now);
      for (let k = 0; k < ticks && steady.tick < target; k++) step(steady);
    }

    // Irregular frames (5-120 ms) with bursts of catch-up ticks.
    const jittery = createMatch(config, 21);
    const c2 = new FixedStepClock(opts);
    const rng = createRng(4);
    for (let now = 0; jittery.tick < target; now += range(rng, 5, 120)) {
      const { ticks } = c2.advance(now);
      for (let k = 0; k < ticks && jittery.tick < target; k++) step(jittery);
    }

    expect(hashWorld(jittery)).toBe(hashWorld(steady));
  });
});
