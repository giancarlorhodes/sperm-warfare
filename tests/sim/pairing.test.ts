/**
 * Phase 1C.1A.3 Checkpoint A.1.3 Stage 5 (Candidate L, F1): a Hold accepted in
 * the same tick as the unit's Morph (either order, no accepted Move/Resume for
 * the unit in between) is released when that Morph rolls back; independent
 * Holds and successful Morphs keep their Hold. One test per row of the Stage 5
 * plan's command-order table (rows 1-25, Q1 human approved), plus lifecycle,
 * cooldown and accounting. Every run goes through the read-only
 * ReleaseObserver, which also checks the counters and the invariant
 * paired => ORDER_HOLD and morphing after every step.
 */
import { describe, expect, it } from 'vitest';
import { buildMatchConfig, SIM_RULES } from '../../src/config';
import { CommandQueue } from '../../src/input/command-queue';
import { CommandLog } from '../../src/loop/recorder';
import {
  CMD_HOLD,
  CMD_MORPH,
  CMD_MOVE,
  CMD_RESUME,
  createMatch,
  hashOrders,
  hashWorld,
  ORDER_HOLD,
  ORDER_MOVE,
  ORDER_NONE,
  ORDER_RECOVER,
  REJECT_CAPACITY,
  REJECT_COOLDOWN,
  REJECT_COUNT,
  RESULT_NONE,
  STATE_SWIMMING,
  TEAM_BLUE,
  TEAM_RED,
} from '../../src/sim';
import { FAIL_SITE, fixture, OPEN_SITE, SEED, U, type Fixture } from './pairing-helpers';

/**
 * Demo arrival with commands enabled: no competitive result, so the twin worlds
 * of the cooldown test can run past the cooldown without the match ending.
 */
const DEMO = buildMatchConfig('tactical', 'scaled', {
  rules: { ...SIM_RULES, commands: true },
});

const M = CMD_MORPH;
const H = CMD_HOLD;
const V = CMD_MOVE;
const R = CMD_RESUME;
/** Move target: open water far from the failing site, so a Move stays active for many ticks. */
const NEAR: readonly [number, number] = OPEN_SITE;

type Step = readonly [kind: number, team?: number, x?: number, y?: number];

interface Case {
  readonly row: string;
  readonly name: string;
  /** Commands at tick 0 (setup), each naming U unless `ids` is given. */
  readonly pre?: readonly Step[];
  /** The tested sequence, all at tick 1. */
  readonly seq: readonly Step[];
  readonly paired: boolean;
  /** Expected F1 releases over the run. */
  readonly released: number;
  /** Expected order of U right after the tested tick. */
  readonly orderAfter: number;
  /**
   * Expected Morph outcome. Defaults to 'rolledBack' when U is held after the
   * tested tick (the held anchor at the tissue is what makes the Morph stall).
   * An unheld unit drifts off the tissue and its Morph can complete.
   */
  readonly outcome?: 'rolledBack' | 'completed';
}

function issue(f: Fixture, steps: readonly Step[]) {
  return steps.map(([kind, team = TEAM_BLUE, x = NEAR[0], y = NEAR[1]]) =>
    f.cmd(kind as 1 | 2 | 3 | 4, [U], team, x, y),
  );
}

/** Steps until world.tick === t; throws instead of spinning if the tick stops advancing. */
function runTo(f: Fixture, t: number) {
  if (!Number.isFinite(t)) throw new Error(`runTo: bad target ${t}`);
  while (f.w.tick < t) {
    const before = f.w.tick;
    f.step();
    if (f.w.tick === before) throw new Error(`runTo: tick stuck at ${before} (result decided?)`);
  }
}

/** Places U at the failing site, runs `pre` at tick 0 and `seq` at tick 1. */
function runCase(c: Case) {
  const f = fixture();
  f.place(U, FAIL_SITE);
  f.step(issue(f, c.pre ?? []));
  f.step(issue(f, c.seq));
  const pairedAfter = f.w.orders.paired[U] === 1;
  const orderAfter = f.w.orders.order[U];
  const outcome = f.settle(U);
  for (let n = 0; n < 10; n++) f.step();
  return { f, pairedAfter, orderAfter, outcome, rep: f.obs.report() };
}

const CASES: readonly Case[] = [
  { row: '1', name: 'M -> H', seq: [[M], [H]], paired: true, released: 1, orderAfter: ORDER_HOLD },
  { row: '2', name: 'H -> M', seq: [[H], [M]], paired: true, released: 1, orderAfter: ORDER_HOLD },
  {
    row: '3',
    name: 'R -> M -> H (autonomous: Resume inapplicable; Codex case)',
    seq: [[R], [M], [H]],
    paired: true,
    released: 1,
    orderAfter: ORDER_HOLD,
  },
  {
    row: '3b',
    name: 'R -> M -> H (unit had a Move: Resume applies first)',
    pre: [[V]],
    seq: [[R], [M], [H]],
    paired: true,
    released: 1,
    orderAfter: ORDER_HOLD,
  },
  {
    row: '4',
    name: 'V -> M -> H',
    seq: [[V], [M], [H]],
    paired: true,
    released: 1,
    orderAfter: ORDER_HOLD,
  },
  {
    row: '5',
    name: 'R -> H -> M',
    seq: [[R], [H], [M]],
    paired: true,
    released: 1,
    orderAfter: ORDER_HOLD,
  },
  {
    row: '6',
    name: 'V -> H -> M',
    seq: [[V], [H], [M]],
    paired: true,
    released: 1,
    orderAfter: ORDER_HOLD,
  },
  {
    row: '7a',
    name: 'M -> R -> H, no order (Q1: Resume inapplicable, pair survives)',
    seq: [[M], [R], [H]],
    paired: true,
    released: 1,
    orderAfter: ORDER_HOLD,
  },
  {
    row: '7b',
    name: 'M -> R -> H, unit had a Move (Q1: accepted Resume clears pending)',
    pre: [[V]],
    seq: [[M], [R], [H]],
    paired: false,
    released: 0,
    orderAfter: ORDER_HOLD,
  },
  {
    row: '8',
    name: 'M -> V -> H',
    seq: [[M], [V], [H]],
    paired: false,
    released: 0,
    orderAfter: ORDER_HOLD,
  },
  {
    row: '9',
    // Resume ends the Hold before the Morph starts: resumeAutonomy puts the
    // (lane-displaced) unit into recovery; the later Morph keeps that order.
    name: 'H -> R -> M',
    seq: [[H], [R], [M]],
    paired: false,
    released: 0,
    orderAfter: ORDER_RECOVER,
  },
  {
    row: '10',
    name: 'H -> V -> M',
    seq: [[H], [V], [M]],
    paired: false,
    released: 0,
    orderAfter: ORDER_MOVE,
  },
  {
    row: '11',
    name: 'M -> H -> R',
    seq: [[M], [H], [R]],
    paired: false,
    released: 0,
    orderAfter: ORDER_NONE,
  },
  {
    row: '12',
    name: 'M -> H -> V',
    seq: [[M], [H], [V]],
    paired: false,
    released: 0,
    orderAfter: ORDER_MOVE,
  },
  {
    row: '13',
    name: 'H -> M -> R',
    seq: [[H], [M], [R]],
    paired: false,
    released: 0,
    orderAfter: ORDER_NONE,
  },
  {
    row: '14',
    name: 'H -> M -> V',
    seq: [[H], [M], [V]],
    paired: false,
    released: 0,
    orderAfter: ORDER_MOVE,
  },
  {
    row: '15',
    name: 'M -> rejected Move (unprojectable target) -> H',
    seq: [[M], [V, TEAM_BLUE, Number.NaN, Number.NaN], [H]],
    paired: true,
    released: 1,
    orderAfter: ORDER_HOLD,
  },
  {
    row: '16',
    name: 'M -> H rejected by cooldown',
    pre: [[H], [R]],
    seq: [[M], [H]],
    paired: false,
    released: 0,
    // The tick-0 Resume put the unit into recovery; the rejected Hold changes nothing.
    orderAfter: ORDER_RECOVER,
  },
  {
    row: '18',
    name: 'M -> H -> duplicate H (rejected) -> duplicate M (rejected)',
    seq: [[M], [H], [H], [M]],
    paired: true,
    released: 1,
    orderAfter: ORDER_HOLD,
  },
  {
    row: '20',
    name: 'Hold at t-1, Morph at t (independent Hold)',
    pre: [[H]],
    seq: [[M]],
    paired: false,
    released: 0,
    orderAfter: ORDER_HOLD,
  },
  {
    row: '21',
    name: 'Morph at t-1, Hold at t (independent Hold; deferred D7 gap)',
    pre: [[M]],
    seq: [[H]],
    paired: false,
    released: 0,
    orderAfter: ORDER_HOLD,
  },
  {
    row: '24',
    name: 'M -> H -> Amber Resume naming the Cyan unit (invalid ID)',
    seq: [[M], [H], [R, TEAM_RED]],
    paired: true,
    released: 1,
    orderAfter: ORDER_HOLD,
  },
];

describe('F1 command-order table (A.1.3 Stage 5)', () => {
  for (const c of CASES) {
    it(`row ${c.row}: ${c.name}`, () => {
      const { f, pairedAfter, orderAfter, outcome, rep } = runCase(c);
      const want = c.outcome ?? (c.orderAfter === ORDER_HOLD ? 'rolledBack' : undefined);
      if (want !== undefined) expect(outcome, 'Morph outcome').toBe(want);
      expect(pairedAfter, 'paired after the tested tick').toBe(c.paired);
      expect(orderAfter, 'order after the tested tick').toBe(c.orderAfter);
      expect(rep.autoReleases, 'F1 releases').toBe(c.released);
      expect(rep.violations, rep.firstViolation ?? '').toBe(0);
      if (c.released === 1) {
        const o = f.w.orders.order[U];
        expect(o === ORDER_NONE || o === ORDER_RECOVER, 'released unit races again').toBe(true);
      }
      if (c.orderAfter === ORDER_HOLD && c.released === 0) {
        // Independent Hold kept through the rollback.
        expect(rep.stillHeldRollbacks).toBe(1);
      }
      expect(f.w.orders.paired[U]).toBe(0);
    });
  }

  it('row 17: H -> M rejected by capacity: no pair, the Hold stays', () => {
    const f = fixture();
    f.place(U, FAIL_SITE);
    const fill: number[] = [];
    for (let i = 10; i < 40; i++) fill.push(i);
    f.step([f.cmd(M, fill)]);
    const before = f.w.roles.morphRejected[TEAM_BLUE * REJECT_COUNT + REJECT_CAPACITY];
    f.step([f.cmd(H, [U]), f.cmd(M, [U])]);
    expect(f.w.roles.morphRejected[TEAM_BLUE * REJECT_COUNT + REJECT_CAPACITY]).toBe(before + 1);
    expect(f.w.orders.paired[U]).toBe(0);
    expect(f.w.orders.order[U]).toBe(ORDER_HOLD);
    for (let n = 0; n < 60; n++) f.step();
    const rep = f.obs.report();
    expect(rep.autoReleases).toBe(0);
    expect(rep.violations, rep.firstViolation ?? '').toBe(0);
  });

  it('row 16 detail: the rejected Hold is counted as a cooldown rejection', () => {
    const f = fixture();
    f.place(U, FAIL_SITE);
    f.step([f.cmd(H, [U]), f.cmd(R, [U])]);
    const before = f.w.roles.holdRejected[TEAM_BLUE * REJECT_COUNT + REJECT_COOLDOWN];
    f.step([f.cmd(M, [U]), f.cmd(H, [U])]);
    expect(f.w.roles.holdRejected[TEAM_BLUE * REJECT_COUNT + REJECT_COOLDOWN]).toBe(before + 1);
  });

  it('row 22: mixed selection: only the failed paired unit is released, the completed one keeps its Hold', () => {
    const f = fixture();
    const V2 = 6;
    f.place(U, FAIL_SITE);
    f.place(V2, OPEN_SITE);
    f.step();
    f.step([f.cmd(M, [U, V2]), f.cmd(H, [U, V2])]);
    expect(f.w.orders.paired[U]).toBe(1);
    expect(f.w.orders.paired[V2]).toBe(1);
    expect(f.settle(U)).toBe('rolledBack');
    expect(f.settle(V2)).toBe('completed');
    const rep = f.obs.report();
    expect(rep.autoReleases).toBe(1);
    expect(rep.heldCompletions).toBe(1);
    expect(f.w.orders.order[V2]).toBe(ORDER_HOLD);
    expect(f.w.orders.paired[V2]).toBe(0);
    expect(rep.violations, rep.firstViolation ?? '').toBe(0);
  });

  it('row 23: Morph and Hold queued while paused land on the same tick and pair', () => {
    const f = fixture();
    f.place(U, FAIL_SITE);
    f.step();
    const q = new CommandQueue(TEAM_BLUE, new CommandLog(64));
    // Paused: world.tick does not advance between the two key presses.
    q.issueMorph(f.w.tick, Int32Array.of(U));
    q.issueHold(f.w.tick, Int32Array.of(U));
    f.step(q.take(f.w.tick));
    expect(f.w.orders.paired[U]).toBe(1);
    expect(f.settle(U)).toBe('rolledBack');
    expect(f.obs.report().autoReleases).toBe(1);
  });

  it('row 25: both teams pair in the same tick; each releases only its own unit', () => {
    const f = fixture();
    const A = f.w.perTeam + U;
    f.place(U, FAIL_SITE);
    f.place(A, FAIL_SITE, true);
    f.step();
    f.step([f.cmd(M, [U]), f.cmd(M, [A], TEAM_RED), f.cmd(H, [U]), f.cmd(H, [A], TEAM_RED)]);
    expect(f.w.orders.paired[U]).toBe(1);
    expect(f.w.orders.paired[A]).toBe(1);
    expect(f.settle(U)).toBe('rolledBack');
    f.settle(A);
    for (let n = 0; n < 5; n++) f.step();
    const rep = f.obs.report();
    expect(rep.autoReleases).toBe(2);
    expect(
      rep.trace
        .filter((e) => e.cls === 'AUTO_RELEASE')
        .map((e) => e.unit)
        .sort(),
    ).toEqual([U, A].sort());
    expect(rep.violations, rep.firstViolation ?? '').toBe(0);
  });
});

describe('F1 lifecycle, cooldown and accounting', () => {
  it('a successful paired Morph keeps its Hold to natural expiry; paired clears at completion', () => {
    const f = fixture();
    f.place(U, OPEN_SITE);
    f.step();
    f.step([f.cmd(M, [U]), f.cmd(H, [U])]);
    expect(f.w.orders.paired[U]).toBe(1);
    expect(f.settle(U)).toBe('completed');
    expect(f.w.orders.paired[U]).toBe(0);
    expect(f.w.orders.order[U]).toBe(ORDER_HOLD);
    const until = f.w.orders.holdUntil[U];
    runTo(f, until + 2);
    const rep = f.obs.report();
    expect(rep.heldCompletions).toBe(1);
    expect(rep.expiries).toBe(1);
    expect(rep.autoReleases).toBe(0);
    expect(rep.violations, rep.firstViolation ?? '').toBe(0);
  });

  it('the automatic release gives exactly the cooldown of a manual Resume at the rollback tick', () => {
    // Demo rules: the released Racer may otherwise win before the cooldown ends.
    // A: paired Morph + Hold, released automatically at rollback step r.
    const a = fixture(SEED, createMatch(DEMO, SEED));
    a.place(U, FAIL_SITE);
    a.step();
    a.step([a.cmd(M, [U]), a.cmd(H, [U])]);
    expect(a.settle(U)).toBe('rolledBack');
    const ev = a.obs.report().trace.find((e) => e.cls === 'AUTO_RELEASE');
    expect(ev).toBeDefined();
    const r = (ev as { tick: number }).tick;
    const cdA = a.w.orders.holdCooldownUntil[U];
    // B: the same, plus a manual Resume applied at the start of step r.
    const b = fixture(SEED, createMatch(DEMO, SEED));
    b.place(U, FAIL_SITE);
    b.step();
    b.step([b.cmd(M, [U]), b.cmd(H, [U])]);
    runTo(b, r);
    b.step([b.cmd(R, [U])]);
    expect(b.obs.report().autoReleases).toBe(0);
    expect(b.obs.report().commandEnds).toBe(1);
    expect(b.w.orders.holdCooldownUntil[U]).toBe(cdA);
    expect(cdA).toBe(r + 150);
    // Boundary: a re-Hold is rejected at cooldown - 1 and accepted at cooldown.
    // A Move away from the egg keeps U swimming (a released Racer otherwise
    // arrives before the cooldown ends); a Move never writes the Hold cooldown.
    a.step([a.cmd(V, [U], TEAM_BLUE, OPEN_SITE[0], OPEN_SITE[1])]);
    expect(a.w.orders.holdCooldownUntil[U]).toBe(cdA);
    runTo(a, cdA - 1);
    expect(a.w.state[U]).toBe(STATE_SWIMMING);
    const rej = a.w.roles.holdRejected[TEAM_BLUE * REJECT_COUNT + REJECT_COOLDOWN];
    a.step([a.cmd(H, [U])]);
    expect(a.w.roles.holdRejected[TEAM_BLUE * REJECT_COUNT + REJECT_COOLDOWN]).toBe(rej + 1);
    expect(a.w.orders.order[U]).not.toBe(ORDER_HOLD);
    a.step([a.cmd(H, [U])]);
    expect(a.w.orders.order[U]).toBe(ORDER_HOLD);
    expect(a.obs.report().violations, a.obs.report().firstViolation ?? '').toBe(0);
  });

  it('the released Racer races again and the match still ends normally; no step after the result', () => {
    const f = fixture();
    f.place(U, FAIL_SITE);
    f.step();
    f.step([f.cmd(M, [U]), f.cmd(H, [U])]);
    expect(f.settle(U)).toBe('rolledBack');
    const eggD = () => Math.hypot(f.w.posX[U] - f.w.arena.eggX, f.w.posY[U] - f.w.arena.eggY);
    const d0 = eggD();
    for (let n = 0; n < 60 && f.w.match.result === RESULT_NONE; n++) f.step();
    expect(eggD()).toBeLessThan(d0);
    while (f.w.match.result === RESULT_NONE && f.w.tick < 3000) f.step();
    expect(f.w.match.result).not.toBe(RESULT_NONE);
    const hw = hashWorld(f.w);
    const ho = hashOrders(f.w);
    f.step([f.cmd(H, [U])]);
    expect(hashWorld(f.w)).toBe(hw);
    expect(hashOrders(f.w)).toBe(ho);
    expect(f.obs.report().violations, f.obs.report().firstViolation ?? '').toBe(0);
  });
});
