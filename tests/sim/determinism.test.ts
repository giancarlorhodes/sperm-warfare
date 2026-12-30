import { describe, expect, it } from 'vitest';
import { buildMatchConfig } from '../../src/config';
import {
  CMD_HOLD,
  CMD_MORPH,
  createMatch,
  hashOrders,
  hashRoles,
  hashWorld,
  ORDER_HOLD,
  resetMatch,
  step,
  type World,
} from '../../src/sim';
import { FixedStepClock } from '../../src/loop/clock';
import { createRng, range } from '../../src/sim/rng';
import { bottleneckScenario } from '../../bench/scenarios';
import { FAIL_SITE, fixture, OPEN_SITE, SEED, TACTICAL, U } from './pairing-helpers';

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

/**
 * A.1.3 Stage 5 (F1, Codex C1): the persistent `orders.paired` flag is part of
 * the production hashOrders (new schema, not comparable with earlier
 * checkpoints; hashWorld and hashRoles are unchanged). pairTick / pairBits are
 * scratch for the command phase of one tick and never influence the future.
 */
describe('F1 pairing state: hashing, replay, reset and isolation', () => {
  type Hashes = [number, number, number];
  const hashes = (w: World): Hashes => [hashWorld(w), hashRoles(w), hashOrders(w)];

  /** A scripted run on `w`: paired M+H at the failing site, an unpaired Hold, a later pair. */
  function script(w: World, ticks: number, between?: (w: World) => void): Hashes[] {
    const f = fixture(SEED, w);
    f.place(U, FAIL_SITE);
    f.place(6, OPEN_SITE);
    f.place(7, [FAIL_SITE[0], FAIL_SITE[1] + 40]);
    const out: Hashes[] = [];
    for (let t = 0; t < ticks; t++) {
      const cmds =
        t === 1
          ? [f.cmd(CMD_MORPH, [U, 6]), f.cmd(CMD_HOLD, [U, 6, 7])]
          : t === 30
            ? [f.cmd(CMD_HOLD, [8]), f.cmd(CMD_MORPH, [8])]
            : [];
      f.step(cmds);
      out.push(hashes(w));
      between?.(w);
    }
    expect(f.obs.report().violations, f.obs.report().firstViolation ?? '').toBe(0);
    return out;
  }

  it('D1: paired is hashed and future-relevant: worlds differing only in paired', () => {
    const a = fixture();
    const b = fixture();
    for (const f of [a, b]) {
      f.place(U, FAIL_SITE);
      f.step();
      f.step([f.cmd(CMD_MORPH, [U]), f.cmd(CMD_HOLD, [U])]);
    }
    expect(a.w.orders.paired[U]).toBe(1);
    b.w.orders.paired[U] = 0; // low-level fixture edit: the only difference
    let compared = 0;
    for (const [key, va] of Object.entries(a.w.orders)) {
      if (!ArrayBuffer.isView(va) || key === 'paired') continue;
      const vb = (b.w.orders as unknown as Record<string, ArrayBufferView>)[key];
      expect(Buffer.from(vb.buffer).equals(Buffer.from(va.buffer)), key).toBe(true);
      compared++;
    }
    expect(compared).toBeGreaterThan(20);
    expect(hashWorld(b.w)).toBe(hashWorld(a.w));
    expect(hashRoles(b.w)).toBe(hashRoles(a.w));
    expect(hashOrders(b.w)).not.toBe(hashOrders(a.w));
    expect(a.settle(U)).toBe('rolledBack');
    expect(b.settle(U)).toBe('rolledBack');
    expect(a.obs.report().autoReleases).toBe(1);
    expect(b.obs.report().autoReleases).toBe(0);
    expect(b.obs.report().stillHeldRollbacks).toBe(1);
    expect(b.w.orders.order[U]).toBe(ORDER_HOLD);
    expect(a.w.orders.order[U]).not.toBe(ORDER_HOLD);
  });

  it('D2: a fresh run equals a replay of the same commands through rollback and release', () => {
    const fresh = script(createMatch(TACTICAL, SEED), 80);
    const replay = script(createMatch(TACTICAL, SEED), 80);
    expect(replay).toEqual(fresh);
    expect(new Set(fresh.map((h) => h[2])).size).toBeGreaterThan(40);
  });

  it('D3: reset mid-Morph and rerun equals a fresh run', () => {
    const w = createMatch(TACTICAL, SEED);
    script(w, 10); // mid-Morph, paired flags set
    expect(w.orders.paired.some((v) => v === 1)).toBe(true);
    resetMatch(w, SEED);
    expect(script(w, 80)).toEqual(script(createMatch(TACTICAL, SEED), 80));
  });

  it('D4: mid-Morph, the paired count equals the accepted same-tick pairs', () => {
    const f = fixture();
    f.place(U, FAIL_SITE);
    f.place(6, OPEN_SITE);
    f.place(7, [FAIL_SITE[0], FAIL_SITE[1] + 40]);
    f.step();
    // U and 6: Morph + Hold (pairs). 7: Hold only. 8: Morph only.
    f.step([f.cmd(CMD_MORPH, [U, 6, 8]), f.cmd(CMD_HOLD, [U, 6, 7])]);
    let n = 0;
    for (let i = 0; i < f.w.capacity; i++) n += f.w.orders.paired[i];
    expect(n).toBe(2);
    expect(f.w.orders.paired[U]).toBe(1);
    expect(f.w.orders.paired[6]).toBe(1);
  });

  it('D5/D6: interleaved worlds equal solo runs; resetting one leaves the other unchanged', () => {
    const solo = script(createMatch(TACTICAL, SEED), 60);
    const wa = createMatch(TACTICAL, SEED);
    const wb = createMatch(TACTICAL, SEED);
    const fa = fixture(SEED, wa);
    const fb = fixture(SEED, wb);
    for (const f of [fa, fb]) {
      f.place(U, FAIL_SITE);
      f.place(6, OPEN_SITE);
      f.place(7, [FAIL_SITE[0], FAIL_SITE[1] + 40]);
    }
    const ha: Hashes[] = [];
    const hb: Hashes[] = [];
    for (let t = 0; t < 60; t++) {
      for (const [f, out] of [
        [fa, ha],
        [fb, hb],
      ] as const) {
        const cmds =
          t === 1
            ? [f.cmd(CMD_MORPH, [U, 6]), f.cmd(CMD_HOLD, [U, 6, 7])]
            : t === 30
              ? [f.cmd(CMD_HOLD, [8]), f.cmd(CMD_MORPH, [8])]
              : [];
        f.step(cmds);
        out.push(hashes(f.w));
      }
      if (t === 20) resetMatch(wa, 99); // D6: world B must not notice
    }
    expect(ha.slice(0, 21)).toEqual(solo.slice(0, 21));
    expect(hb).toEqual(solo);
  });

  it('D7: stale pairing scratch between steps never changes the future', () => {
    const clean = script(createMatch(TACTICAL, SEED), 80);
    const dirty = script(createMatch(TACTICAL, SEED), 80, (w) => {
      // Any stale value a past tick can leave: tick < world.tick, any bits.
      const o = w.orders;
      for (let i = 0; i < w.capacity; i++) {
        o.pairTick[i] = (i & 1) === 0 ? w.tick - 1 : -1;
        o.pairBits[i] = i % 4;
      }
    });
    expect(dirty).toEqual(clean);
  });

  it('D8: resetMatch clears paired, pairTick and pairBits', () => {
    const w = createMatch(TACTICAL, SEED);
    script(w, 5);
    expect(w.orders.paired.some((v) => v === 1)).toBe(true);
    expect(w.orders.pairTick.some((v) => v !== -1)).toBe(true);
    resetMatch(w, SEED);
    expect(w.orders.paired.every((v) => v === 0)).toBe(true);
    expect(w.orders.pairTick.every((v) => v === -1)).toBe(true);
    expect(w.orders.pairBits.every((v) => v === 0)).toBe(true);
  });
});
