/**
 * A.1.3 Stage 5 (Codex C2): the read-only ReleaseObserver (bench/trackers.ts)
 * classifies every Hold end and every Morph outcome, and reports anything
 * unexplained as a VIOLATION. O1-O6 check each legal class; O7/O8 are negative
 * controls proving that an illegal release or a second cooldown write is
 * caught. The Codex clarification (rejected / unauthorised / inapplicable
 * commands on the rollback tick must not mask an AUTO_RELEASE or be counted as
 * COMMAND_END) is covered by the 'rollback-tick commands' block.
 */
import { describe, expect, it } from 'vitest';
import {
  CMD_HOLD,
  CMD_MORPH,
  CMD_MOVE,
  CMD_RESUME,
  finishOrder,
  hashOrders,
  hashRoles,
  hashWorld,
  NO_COMMANDS,
  ORDER_HOLD,
  ORDER_NONE,
  ORDER_RECOVER,
  OUTCOME_CANCELLED,
  REJECT_ALREADY,
  REJECT_COUNT,
  step,
  TEAM_BLUE,
  TEAM_RED,
} from '../../src/sim';
import { FAIL_SITE, fixture, OPEN_SITE, U, type Fixture } from '../sim/pairing-helpers';

const M = CMD_MORPH;
const H = CMD_HOLD;
const R = CMD_RESUME;
const V = CMD_MOVE;
const COOLDOWN = 150;

/** Paired (same-tick) Morph + Hold at the failing site, issued at tick 1. */
function pairedAtFailSite(): Fixture {
  const f = fixture();
  f.place(U, FAIL_SITE);
  f.step();
  f.step([f.cmd(M, [U]), f.cmd(H, [U])]);
  expect(f.w.orders.paired[U]).toBe(1);
  return f;
}

/** Independent Hold (tick 0) then Morph (tick 1) at the failing site. */
function independentAtFailSite(): Fixture {
  const f = fixture();
  f.place(U, FAIL_SITE);
  f.step([f.cmd(H, [U])]);
  f.step([f.cmd(M, [U])]);
  expect(f.w.orders.paired[U]).toBe(0);
  return f;
}

/** The step tick at which U's Morph rolls back (from an identical twin run). */
function rollbackTick(make: () => Fixture): number {
  const twin = make();
  expect(twin.settle(U)).toBe('rolledBack');
  const ev = twin.obs
    .report()
    .trace.find(
      (e) => e.unit === U && (e.cls === 'AUTO_RELEASE' || e.cls === 'STILL_HELD_ROLLBACK'),
    );
  expect(ev).toBeDefined();
  return (ev as { tick: number }).tick;
}

function stepTo(f: Fixture, t: number) {
  while (f.w.tick < t) {
    const before = f.w.tick;
    f.step();
    if (f.w.tick === before) throw new Error(`tick stuck at ${before}`);
  }
}

const clean = (f: Fixture) =>
  expect(f.obs.report().violations, f.obs.report().firstViolation ?? '').toBe(0);

describe('ReleaseObserver classes', () => {
  it('O1: a paired failed Morph is an AUTO_RELEASE with one cooldown and a legal order', () => {
    const f = pairedAtFailSite();
    expect(f.settle(U)).toBe('rolledBack');
    const rep = f.obs.report();
    expect(rep.autoReleases).toBe(1);
    const ev = rep.trace.find((e) => e.cls === 'AUTO_RELEASE');
    const ord = f.w.orders.order[U];
    expect(ord === ORDER_NONE || ord === ORDER_RECOVER).toBe(true);
    expect(f.w.orders.holdCooldownUntil[U]).toBe((ev as { tick: number }).tick + COOLDOWN);
    expect(f.w.orders.paired[U]).toBe(0);
    clean(f);
  });

  it('O2: an independent Hold (Hold at t-1, Morph at t) is a STILL_HELD_ROLLBACK', () => {
    const f = independentAtFailSite();
    const until = f.w.orders.holdUntil[U];
    expect(f.settle(U)).toBe('rolledBack');
    const rep = f.obs.report();
    expect(rep.stillHeldRollbacks).toBe(1);
    expect(rep.autoReleases).toBe(0);
    expect(f.w.orders.order[U]).toBe(ORDER_HOLD);
    expect(f.w.orders.holdUntil[U]).toBe(until);
    clean(f);
  });

  it('O3: a natural Hold expiry is an EXPIRY, never a release', () => {
    const f = fixture();
    f.place(U, OPEN_SITE);
    f.step([f.cmd(H, [U])]);
    const until = f.w.orders.holdUntil[U];
    stepTo(f, until + 2);
    const rep = f.obs.report();
    expect(rep.expiries).toBe(1);
    expect(rep.autoReleases).toBe(0);
    expect(f.w.orders.holdCooldownUntil[U]).toBe(until + COOLDOWN);
    clean(f);
  });

  it('O4: a manual Resume or a Move during a Hold is a COMMAND_END', () => {
    for (const kind of [R, V] as const) {
      const f = fixture();
      f.place(U, OPEN_SITE);
      f.step([f.cmd(H, [U])]);
      for (let n = 0; n < 5; n++) f.step();
      const t = f.w.tick;
      f.step([f.cmd(kind, [U], TEAM_BLUE, FAIL_SITE[0], FAIL_SITE[1])]);
      const rep = f.obs.report();
      expect(rep.commandEnds, `kind ${kind}`).toBe(1);
      expect(rep.autoReleases).toBe(0);
      expect(f.w.orders.holdCooldownUntil[U]).toBe(t + COOLDOWN);
      clean(f);
    }
  });

  it('O5: a successful paired Morph is a HELD_COMPLETION', () => {
    const f = fixture();
    f.place(U, OPEN_SITE);
    f.step();
    f.step([f.cmd(M, [U]), f.cmd(H, [U])]);
    expect(f.settle(U)).toBe('completed');
    expect(f.obs.report().heldCompletions).toBe(1);
    expect(f.w.orders.order[U]).toBe(ORDER_HOLD);
    clean(f);
  });

  it('O6: counters are checked every step (a corrupted holding counter is reported)', () => {
    const f = pairedAtFailSite();
    expect(f.settle(U)).toBe('rolledBack');
    clean(f);
    f.w.orders.holding[TEAM_BLUE]++; // test-only corruption
    f.step();
    expect(f.obs.report().violations).toBeGreaterThanOrEqual(1);
    expect(f.obs.report().firstViolation).toMatch(/holding/);
  });
});

describe('ReleaseObserver negative controls', () => {
  it('O7: releasing an INDEPENDENT Hold at its rollback step is a VIOLATION', () => {
    const r = rollbackTick(independentAtFailSite);
    const f = independentAtFailSite();
    stepTo(f, r);
    expect(f.w.orders.order[U]).toBe(ORDER_HOLD);
    expect(f.w.roles.morphing[U]).toBe(1);
    // Manual observed step with a test-only illegal release between the command
    // phase and the simulation step.
    f.obs.beforeCommands(f.w);
    f.obs.afterCommands(f.w);
    finishOrder(f.w, U, OUTCOME_CANCELLED);
    step(f.w, NO_COMMANDS);
    f.obs.afterStep(f.w);
    const rep = f.obs.report();
    expect(rep.violations).toBeGreaterThanOrEqual(1);
    expect(rep.stillHeldRollbacks).toBe(0);
    expect(rep.firstViolation).toMatch(/independent Hold released/);
  });

  it('O8: a second cooldown write on an automatic release is a VIOLATION', () => {
    const r = rollbackTick(pairedAtFailSite);
    const f = pairedAtFailSite();
    stepTo(f, r);
    f.obs.beforeCommands(f.w);
    f.obs.afterCommands(f.w);
    step(f.w, NO_COMMANDS);
    // Test-only: as if the Hold had been ended (and its cooldown started) twice.
    f.w.orders.holdCooldownUntil[U] += COOLDOWN;
    f.obs.afterStep(f.w);
    const rep = f.obs.report();
    expect(rep.autoReleases).toBe(0);
    expect(rep.violations).toBeGreaterThanOrEqual(1);
    expect(rep.firstViolation).toMatch(/paired rollback/);
  });
});

describe('rollback-tick commands (Codex clarification 2)', () => {
  const R0 = () => rollbackTick(pairedAtFailSite);

  const cases: [string, (f: Fixture) => ReturnType<Fixture['cmd']>[]][] = [
    [
      'a rejected Move (unprojectable target)',
      (f) => [f.cmd(V, [U], TEAM_BLUE, Number.NaN, Number.NaN)],
    ],
    ['an unauthorised Amber Resume naming the Cyan unit', (f) => [f.cmd(R, [U], TEAM_RED)]],
    [
      'an unauthorised Amber Move naming the Cyan unit',
      (f) => [f.cmd(V, [U], TEAM_RED, 2000, 1650)],
    ],
    ['a rejected Hold (already holding)', (f) => [f.cmd(H, [U])]],
    ['a rejected Morph (already morphing)', (f) => [f.cmd(M, [U])]],
    [
      'all of them in one tick',
      (f) => [
        f.cmd(V, [U], TEAM_BLUE, Number.NaN, Number.NaN),
        f.cmd(R, [U], TEAM_RED),
        f.cmd(H, [U]),
        f.cmd(M, [U]),
      ],
    ],
  ];
  for (const [name, make] of cases) {
    it(`${name} on the rollback tick still gives AUTO_RELEASE, not COMMAND_END`, () => {
      const r = R0();
      const f = pairedAtFailSite();
      stepTo(f, r);
      const rejectedBefore = f.w.orders.commandsRejected;
      const alreadyBefore = f.w.roles.holdRejected[TEAM_BLUE * REJECT_COUNT + REJECT_ALREADY];
      f.step(make(f));
      const rep = f.obs.report();
      expect(rep.autoReleases).toBe(1);
      expect(rep.commandEnds).toBe(0);
      expect(rep.trace.find((e) => e.cls === 'AUTO_RELEASE')?.tick).toBe(r);
      expect(f.w.orders.paired[U]).toBe(0);
      const ord = f.w.orders.order[U];
      expect(ord === ORDER_NONE || ord === ORDER_RECOVER).toBe(true);
      expect(f.w.orders.holdCooldownUntil[U]).toBe(r + COOLDOWN);
      // The commands were really rejected / inapplicable (not silently dropped by the fixture).
      const rejected =
        f.w.orders.commandsRejected -
        rejectedBefore +
        (f.w.roles.holdRejected[TEAM_BLUE * REJECT_COUNT + REJECT_ALREADY] - alreadyBefore);
      if (name !== 'a rejected Morph (already morphing)')
        expect(rejected).toBeGreaterThanOrEqual(1);
      clean(f);
    });
  }

  it('contrast: an ACCEPTED Resume on the rollback tick is a COMMAND_END, then a free rollback', () => {
    const r = R0();
    const f = pairedAtFailSite();
    stepTo(f, r);
    f.step([f.cmd(R, [U])]);
    const rep = f.obs.report();
    expect(rep.commandEnds).toBe(1);
    expect(rep.autoReleases).toBe(0);
    expect(rep.freeRollbacks).toBe(1);
    expect(f.w.orders.holdCooldownUntil[U]).toBe(r + COOLDOWN);
    clean(f);
  });

  it('the observer split does not change the simulation (observed = plain step)', () => {
    const r = R0();
    const f = pairedAtFailSite();
    const g = pairedAtFailSite();
    stepTo(f, r);
    while (g.w.tick < r) step(g.w);
    const cf = [f.cmd(R, [U], TEAM_RED), f.cmd(H, [U])];
    f.step(cf);
    step(
      g.w,
      cf.map((c) => ({ ...c })),
    );
    for (let n = 0; n < 40; n++) {
      f.step();
      step(g.w);
    }
    expect(hashWorld(f.w)).toBe(hashWorld(g.w));
    expect(hashRoles(f.w)).toBe(hashRoles(g.w));
    expect(hashOrders(f.w)).toBe(hashOrders(g.w));
  });
});
