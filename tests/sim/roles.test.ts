/**
 * Phase 1C.1A.3 Checkpoint A: Blocker morphing, Hold, Blocker contacts and
 * victory eligibility. Seeded and tick-based. Unit-level tests may place units
 * directly (bench/scenarios helpers); the gameplay tests in
 * tests/gameplay/blockers.test.ts never write state.
 */
import { describe, expect, it } from 'vitest';
import { buildMatchConfig, MATCH_RULES, ROLES, type MatchConfig } from '../../src/config';
import { LANE_CHANNEL } from '../../src/config/arena';
import { CommandLog, replay } from '../../src/loop/recorder';
import {
  blockerCap,
  blockerRadius,
  blockerSlotsLeft,
  CMD_HOLD,
  CMD_MORPH,
  CMD_MOVE,
  CMD_RESUME,
  checkVictory,
  contactRadius,
  createMatch,
  hashOrders,
  hashRoles,
  hashWorld,
  inKeepOut,
  isClear,
  isEligibleRacer,
  hash32,
  morphTicks,
  ORDER_HOLD,
  ORDER_MOVE,
  ORDER_NONE,
  REJECT_ALREADY,
  REJECT_CAPACITY,
  REJECT_COOLDOWN,
  REJECT_KEEPOUT,
  rankMorphCandidates,
  resetMatch,
  RESULT_NONE,
  ROLE_BLOCKER,
  ROLE_RACER,
  step,
  TEAM_BLUE,
  TEAM_RED,
  type Command,
  type CommandKind,
  type World,
} from '../../src/sim';
import { placeUnit } from '../../bench/scenarios';

const tactical = buildMatchConfig('tactical', 'scaled', { rules: MATCH_RULES });
const withRoles = (preset: 'squad' | 'tactical', roles: MatchConfig['roles']) =>
  buildMatchConfig(preset, 'scaled', { rules: MATCH_RULES, roles });

let seq = 0;
function cmd(w: World, kind: CommandKind, ids: number[], team = TEAM_BLUE, x = 0, y = 0): Command {
  return { tick: w.tick, seq: ++seq, team, kind, ids: Int32Array.from(ids), x, y };
}
const range = (a: number, b: number) => Array.from({ length: b - a }, (_, k) => a + k);
function run(w: World, ticks: number): void {
  for (let t = 0; t < ticks && w.match.result === RESULT_NONE; t++) step(w);
}

describe('roles: initial state and cap', () => {
  it('starts every match all-Racer, with no role pass active', () => {
    const w = createMatch(tactical, 1);
    for (let i = 0; i < w.capacity; i++) {
      expect(w.roles.role[i]).toBe(ROLE_RACER);
      expect(w.roles.radius[i]).toBe(w.config.racer.radius);
    }
    expect(w.roles.bodies).toBe(0);
  });

  it('caps specialists at floor(30%) and always keeps one Racer', () => {
    const cap = (preset: 'squad' | 'tactical' | 'skirmish' | 'battle') =>
      blockerCap(createMatch(buildMatchConfig(preset, 'scaled', { rules: MATCH_RULES }), 1));
    expect([cap('squad'), cap('tactical'), cap('skirmish'), cap('battle')]).toEqual([
      3, 30, 60, 150,
    ]);
    const all = createMatch(
      withRoles('squad', { ...ROLES, blocker: { ...ROLES.blocker, capFraction: 1 } }),
      1,
    );
    expect(blockerCap(all)).toBe(all.perTeam - 1);
  });
});

describe('morph', () => {
  it('converts with partial acceptance, farthest from the egg first', () => {
    const w = createMatch(tactical, 2);
    const ids = range(0, w.perTeam);
    step(w, [cmd(w, CMD_MORPH, ids)]);
    expect(w.roles.morphAccepted[TEAM_BLUE]).toBe(30);
    expect(w.roles.morphRejected[REJECT_CAPACITY]).toBe(70);
    expect(blockerSlotsLeft(w, TEAM_BLUE)).toBe(0);
    // Every converting unit is at least as far from the egg (start of tick) as every kept Racer.
    const d = (i: number) => Math.hypot(w.prevX[i] - w.arena.eggX, w.prevY[i] - w.arena.eggY);
    let minConv = Infinity;
    let maxKept = -Infinity;
    for (const i of ids) {
      if (w.roles.morphing[i] === 1) minConv = Math.min(minConv, d(i));
      else maxKept = Math.max(maxKept, d(i));
    }
    expect(minConv).toBeGreaterThanOrEqual(maxKept - 6); // units moved one tick after selection
  });

  it('is independent of selection order and never double-reserves', () => {
    const a = createMatch(tactical, 3);
    const b = createMatch(tactical, 3);
    step(a, [cmd(a, CMD_MORPH, range(0, 100))]);
    step(b, [cmd(b, CMD_MORPH, range(0, 100).reverse())]);
    expect(hashRoles(a)).toBe(hashRoles(b));
    step(a, [cmd(a, CMD_MORPH, range(0, 100))]);
    expect(a.roles.morphingCount[TEAM_BLUE]).toBe(30);
    expect(a.roles.morphRejected[REJECT_ALREADY]).toBe(30);
    expect(a.roles.morphRejected[REJECT_CAPACITY]).toBe(70 + 70);
  });

  it('cannot convert enemy units', () => {
    const w = createMatch(tactical, 4);
    step(w, [cmd(w, CMD_MORPH, [w.perTeam, w.perTeam + 1], TEAM_BLUE)]);
    expect(w.roles.bodies).toBe(0);
    expect(w.orders.commandsRejected).toBe(1);
  });

  it('completes after morphSeconds: Blocker radius, slower, permanent', () => {
    const w = createMatch(tactical, 5);
    step(w, [cmd(w, CMD_MORPH, [0])]);
    expect(w.roles.morphing[0]).toBe(1);
    run(w, morphTicks(w) + 1);
    expect(w.roles.role[0]).toBe(ROLE_BLOCKER);
    expect(w.roles.morphing[0]).toBe(0);
    expect(w.roles.radius[0]).toBe(blockerRadius(w));
    expect(w.roles.blockers[TEAM_BLUE]).toBe(1);
    const sx = w.posX[0];
    const sy = w.posY[0];
    run(w, 60);
    // An autonomous Blocker station-keeps: it does not race for the egg.
    expect(Math.hypot(w.posX[0] - sx, w.posY[0] - sy)).toBeLessThan(25);
    expect(w.speed[0]).toBeLessThanOrEqual(w.maxSpeed[0] * ROLES.blocker.speedScale + 1e-9);
  });

  it('rejects conversion inside the egg keep-out ring', () => {
    const w = createMatch(tactical, 6);
    placeUnit(w, 0, w.arena.eggX, w.arena.eggY + 230, 0, -1, LANE_CHANNEL, 2);
    expect(inKeepOut(w, w.posX[0], w.posY[0], w.config.racer.radius)).toBe(true);
    step(w, [cmd(w, CMD_MORPH, [0])]);
    expect(w.roles.morphRejected[REJECT_KEEPOUT]).toBe(1);
    expect(w.roles.bodies).toBe(0);
  });

  it('rolls back to a clear Racer when there is no room to grow', () => {
    const w = createMatch(tactical, 7);
    // Find open water that fits a Racer but not a Blocker (next to tissue).
    let px = -1;
    let py = -1;
    for (let y = 1500; y < 1700 && px < 0; y += 1) {
      for (let x = 1925; x < 1945; x += 0.25) {
        if (
          isClear(w.arena, x, y, w.config.racer.radius) &&
          !isClear(w.arena, x, y, w.config.racer.radius * 1.5)
        ) {
          px = x;
          py = y;
          break;
        }
      }
    }
    expect(px).toBeGreaterThan(0);
    placeUnit(w, 0, px, py, 0, -1, LANE_CHANNEL, 1);
    step(w, [cmd(w, CMD_MORPH, [0]), cmd(w, CMD_HOLD, [0])]);
    run(w, 60);
    expect(w.roles.morphFailed[TEAM_BLUE]).toBe(1);
    expect(w.roles.role[0]).toBe(ROLE_RACER);
    expect(w.roles.radius[0]).toBe(w.config.racer.radius);
    expect(w.roles.bodies).toBe(0);
    expect(blockerSlotsLeft(w, TEAM_BLUE)).toBe(blockerCap(w));
    expect(isClear(w.arena, w.posX[0], w.posY[0], w.roles.radius[0])).toBe(true);
  });
});

describe('victory eligibility', () => {
  it('never lets a Blocker or a morphing unit make contact', () => {
    const w = createMatch(tactical, 8);
    step(w, [cmd(w, CMD_MORPH, [0, 1])]);
    run(w, morphTicks(w) + 2);
    // Unit 0 is a Blocker, unit 1 too; put both on a path through the membrane.
    const { eggX, eggY } = w.arena;
    const r = contactRadius(w);
    for (const i of [0, 1]) {
      w.prevX[i] = eggX;
      w.prevY[i] = eggY + r + 4;
      w.posX[i] = eggX;
      w.posY[i] = eggY + r - 4;
    }
    checkVictory(w);
    expect(w.match.result).toBe(RESULT_NONE);
  });

  it('a rolled-back unit inside the contact circle cannot win until it has left it', () => {
    const w = createMatch(tactical, 9);
    const { eggX, eggY } = w.arena;
    const r = contactRadius(w);
    w.roles.contactBlocked[0] = 1;
    w.prevX[0] = w.posX[0] = eggX;
    w.prevY[0] = w.posY[0] = eggY + r - 2;
    checkVictory(w);
    expect(w.match.result).toBe(RESULT_NONE);
    expect(w.roles.contactBlocked[0]).toBe(1);
    w.posY[0] = eggY + r + 3;
    checkVictory(w);
    expect(w.roles.contactBlocked[0]).toBe(0);
    w.prevY[0] = eggY + r + 3;
    w.posY[0] = eggY + r - 3;
    checkVictory(w);
    expect(w.match.result).not.toBe(RESULT_NONE);
  });
});

describe('hold', () => {
  const holdTicks = ROLES.hold.seconds * tactical.sim.tickRate;

  it('anchors at the position when the command applies, keeps station and expires', () => {
    const w = createMatch(tactical, 10);
    run(w, 40);
    const ax = w.posX[3];
    const ay = w.posY[3];
    step(w, [cmd(w, CMD_HOLD, [3])]);
    expect(w.orders.order[3]).toBe(ORDER_HOLD);
    expect(w.orders.slotX[3]).toBe(ax);
    expect(w.orders.slotY[3]).toBe(ay);
    let maxDev = 0;
    let settled = 0;
    for (let t = 1; t < holdTicks - 1; t++) {
      step(w);
      // Momentum carries a fast swimmer ~27 wu past the anchor (110 wu/s at
      // decel 220); it brakes, turns and is back inside the deadband by ~2.5 s.
      if (t <= 30) maxDev = Math.max(maxDev, Math.hypot(w.posX[3] - ax, w.posY[3] - ay));
      if (t > 90) settled = Math.max(settled, Math.hypot(w.posX[3] - ax, w.posY[3] - ay));
    }
    expect(w.orders.order[3]).toBe(ORDER_HOLD);
    expect(maxDev).toBeLessThan(40);
    expect(settled).toBeLessThanOrEqual(ROLES.hold.deadband + 1);
    step(w);
    step(w);
    expect(w.orders.order[3]).toBe(ORDER_NONE);
    expect(w.roles.holdExpired[TEAM_BLUE]).toBe(1);
    expect(w.orders.holding[TEAM_BLUE]).toBe(0);
  });

  it('rejects a refresh while holding and a new Hold during the cooldown', () => {
    const w = createMatch(tactical, 11);
    step(w, [cmd(w, CMD_HOLD, [0, 1])]);
    step(w, [cmd(w, CMD_HOLD, [0])]);
    expect(w.roles.holdRejected[REJECT_ALREADY]).toBe(1);
    step(w, [cmd(w, CMD_MOVE, [1], TEAM_BLUE, 1500, 1500)]);
    expect(w.orders.order[1]).toBe(ORDER_MOVE);
    step(w, [cmd(w, CMD_HOLD, [1])]);
    expect(w.roles.holdRejected[REJECT_COOLDOWN]).toBe(1);
    expect(w.orders.order[1]).toBe(ORDER_MOVE);
    run(w, ROLES.hold.cooldownSeconds * tactical.sim.tickRate);
    step(w, [cmd(w, CMD_HOLD, [1])]);
    expect(w.orders.order[1]).toBe(ORDER_HOLD);
  });

  it('A (Resume) cancels a Hold; Move and Morph in one tick both apply', () => {
    const w = createMatch(tactical, 12);
    step(w, [cmd(w, CMD_HOLD, [0])]);
    step(w, [cmd(w, CMD_RESUME, [0])]);
    expect(w.orders.order[0]).toBe(ORDER_NONE);
    expect(w.orders.holding[TEAM_BLUE]).toBe(0);
    step(w, [cmd(w, CMD_MOVE, [5], TEAM_BLUE, 1500, 1500), cmd(w, CMD_MORPH, [5])]);
    expect(w.orders.order[5]).toBe(ORDER_MOVE);
    expect(w.roles.morphing[5]).toBe(1);
  });
});

describe('blocker contacts', () => {
  /** A held wall of n Blue Blockers across the channel at y = 1500, Red racing up it. */
  function wall(n: number, config: MatchConfig = tactical, seed = 20261221) {
    const w = createMatch(config, seed);
    const ids = range(0, n);
    for (const i of ids)
      placeUnit(w, i, 1940 + (120 * (i + 0.5)) / n, 1500, 0, -1, LANE_CHANNEL, 1);
    step(w, [cmd(w, CMD_MORPH, ids)]);
    run(w, 199);
    step(w, [cmd(w, CMD_HOLD, ids)]);
    let first = -1;
    while (w.tick < 700 && w.match.result === RESULT_NONE && first < 0) {
      step(w);
      for (let i = w.perTeam; i < w.capacity; i++) {
        if (Math.abs(w.posX[i] - 2000) < 75 && w.posY[i] < 1480) first = w.tick;
      }
    }
    return { w, first };
  }

  it('a held wall across the channel physically delays the enemy, bounded by anti-lockdown', () => {
    const control = wall(0).first;
    const full = wall(7);
    expect(full.first - control).toBeGreaterThanOrEqual(20);
    const al = ROLES.antiLockdown;
    const blockedBound =
      (al.pinSeconds + al.passSeconds) * tactical.sim.tickRate + al.pinGraceTicks;
    expect(full.w.roles.maxBlockedTicks).toBeLessThanOrEqual(blockedBound);
    // Clearance invariant: every swimming unit is clear of tissue at its own radius.
    for (let i = 0; i < full.w.capacity; i++) {
      if (full.w.state[i] !== 0) continue;
      expect(isClear(full.w.arena, full.w.posX[i], full.w.posY[i], full.w.roles.radius[i])).toBe(
        true,
      );
    }
    expect(full.w.stats.totalCollisionFallbacks).toBe(0);
  });

  it('with a long pin limit Racers are held longer (the squeeze fallback works)', () => {
    const long = withRoles('tactical', {
      ...ROLES,
      antiLockdown: { ...ROLES.antiLockdown, pinSeconds: 60 },
    });
    const a = wall(7);
    const b = wall(7, long);
    expect(b.first).toBeGreaterThanOrEqual(a.first);
  });
});

describe('determinism, replay, mirror and reset', () => {
  function script(w: World, log?: CommandLog) {
    // Each run numbers its commands from 1, like a fresh CommandQueue
    // (Move groups record the seq, so it is part of hashOrders).
    let local = 0;
    const push = (c: Command) => {
      const own = { ...c, seq: ++local };
      log?.record(own);
      return own;
    };
    const s: Record<number, Command[]> = {};
    return (t: number): Command[] => {
      if (!(t in s)) {
        s[t] =
          t === 0
            ? [push(cmd(w, CMD_MORPH, range(60, 90)))]
            : t === 40
              ? [push(cmd(w, CMD_HOLD, range(60, 100)))]
              : t === 250
                ? [push(cmd(w, CMD_MOVE, range(60, 75), TEAM_BLUE, 1900, 1700))]
                : [];
      }
      return s[t];
    };
  }

  it('same seed and commands give identical world, order and role hashes; replay reproduces them', () => {
    const a = createMatch(tactical, 13);
    const b = createMatch(tactical, 13);
    const log = new CommandLog(1000);
    const sa = script(a, log);
    const sb = script(b);
    for (let t = 0; t < 400; t++) {
      step(a, sa(t));
      step(b, sb(t));
    }
    expect([hashWorld(a), hashOrders(a), hashRoles(a)]).toEqual([
      hashWorld(b),
      hashOrders(b),
      hashRoles(b),
    ]);
    const r = replay(tactical, 13, log, 400);
    expect([hashWorld(r), hashOrders(r), hashRoles(r)]).toEqual([
      hashWorld(a),
      hashOrders(a),
      hashRoles(a),
    ]);
  });

  it('mirrored commands for both teams keep mirror partners mirrored', () => {
    const w = createMatch(tactical, 14);
    const pt = w.perTeam;
    const both = (kind: CommandKind, ids: number[]) => [
      cmd(w, kind, ids, TEAM_BLUE),
      cmd(
        w,
        kind,
        ids.map((i) => i + pt),
        TEAM_RED,
      ),
    ];
    step(w, both(CMD_MORPH, range(70, 100)));
    let drift = 0;
    for (let t = 0; t < 90; t++) {
      step(w, t === 35 ? both(CMD_HOLD, range(70, 100)) : []);
      for (let i = 0; i < pt; i++) {
        drift = Math.max(
          drift,
          Math.abs(w.posX[i] - (w.arena.width - w.posX[i + pt])),
          Math.abs(w.posY[i] - w.posY[i + pt]),
        );
        expect(w.roles.role[i]).toBe(w.roles.role[i + pt]);
      }
    }
    expect(drift).toBeLessThan(0.1);
  });

  it('restart restores the all-Racer state exactly', () => {
    const w = createMatch(tactical, 15);
    step(w, [cmd(w, CMD_MORPH, range(0, 50)), cmd(w, CMD_HOLD, range(0, 50))]);
    run(w, 80);
    resetMatch(w, 15);
    const fresh = createMatch(tactical, 15);
    expect([hashWorld(w), hashOrders(w), hashRoles(w)]).toEqual([
      hashWorld(fresh),
      hashOrders(fresh),
      hashRoles(fresh),
    ]);
  });

  it('a match with role commands but no successful conversion leaves the world hash path unchanged', () => {
    const a = createMatch(tactical, 16);
    const b = createMatch(tactical, 16);
    placeUnit(a, 0, a.arena.eggX, a.arena.eggY + 230, 0, -1, LANE_CHANNEL, 2);
    placeUnit(b, 0, b.arena.eggX, b.arena.eggY + 230, 0, -1, LANE_CHANNEL, 2);
    step(a, [cmd(a, CMD_MORPH, [0])]); // rejected: keep-out
    step(b);
    run(a, 100);
    run(b, 100);
    expect(hashWorld(a)).toBe(hashWorld(b));
  });
});

describe('A4: exact Hold cooldown boundaries (30 Hz)', () => {
  const holdT = ROLES.hold.seconds * tactical.sim.tickRate; // 150
  const coolT = ROLES.hold.cooldownSeconds * tactical.sim.tickRate; // 150

  it('natural expiry: Hold at 0 -> holding through step 149 -> next Hold accepted at 300, not 299', () => {
    const w = createMatch(tactical, 21);
    step(w, [cmd(w, CMD_HOLD, [0])]);
    while (w.tick < holdT - 1) step(w);
    expect(w.orders.order[0]).toBe(ORDER_HOLD); // step 149 still runs holding
    step(w);
    expect(w.orders.order[0]).toBe(ORDER_NONE);
    while (w.tick < holdT + coolT - 1) step(w);
    step(w, [cmd(w, CMD_HOLD, [0])]); // applied at 299
    expect(w.orders.order[0]).toBe(ORDER_NONE);
    expect(w.roles.holdRejected[REJECT_COOLDOWN]).toBe(1);
    step(w, [cmd(w, CMD_HOLD, [0])]); // applied at 300
    expect(w.orders.order[0]).toBe(ORDER_HOLD);
  });
});

describe('FC2: rollback step semantics (tick++ precedes checkVictory)', () => {
  /** A morph next to tissue that rolls back; returns the step index t in which it did. */
  function rollback(seed: number): { w: World; t: number } {
    const w = createMatch(tactical, seed);
    let px = -1;
    let py = -1;
    for (let y = 1500; y < 1700 && px < 0; y += 1) {
      for (let x = 1925; x < 1945; x += 0.25) {
        if (
          isClear(w.arena, x, y, w.config.racer.radius) &&
          !isClear(w.arena, x, y, w.config.racer.radius * 1.5)
        ) {
          px = x;
          py = y;
          break;
        }
      }
    }
    placeUnit(w, 0, px, py, 0, -1, LANE_CHANNEL, 1);
    step(w, [cmd(w, CMD_MORPH, [0]), cmd(w, CMD_HOLD, [0])]);
    while (w.roles.morphFailed[TEAM_BLUE] === 0 && w.tick < 100) step(w);
    expect(w.roles.morphFailed[TEAM_BLUE]).toBe(1);
    return { w, t: w.tick - 1 };
  }

  it('records the step index; ineligible in step t, eligible again in step t+1', () => {
    const { w, t } = rollback(51);
    expect(w.roles.roleChangeStep[0]).toBe(t);
    expect(isEligibleRacer(w, 0)).toBe(false);
    // A swept contact through the membrane "in step t" never scores.
    const { eggX, eggY } = w.arena;
    const r = contactRadius(w);
    w.prevX[0] = eggX;
    w.prevY[0] = eggY + r + 4;
    w.posX[0] = eggX;
    w.posY[0] = eggY + r - 4;
    checkVictory(w);
    expect(w.match.result).toBe(RESULT_NONE);
    // Step t+1 (as checkVictory sees it after the next tick++): eligible, and
    // a real swept contact scores.
    w.tick++;
    expect(isEligibleRacer(w, 0)).toBe(true);
    checkVictory(w);
    expect(w.match.result).not.toBe(RESULT_NONE);
  });

  it('a rolled-back unit inside the contact circle is blocked until a step ends outside', () => {
    const { w } = rollback(52);
    const { eggX, eggY } = w.arena;
    const r = contactRadius(w);
    w.roles.contactBlocked[0] = 1;
    w.tick++;
    w.prevX[0] = w.posX[0] = eggX;
    w.prevY[0] = eggY + r - 2;
    w.posY[0] = eggY + r - 1;
    checkVictory(w);
    expect(w.match.result).toBe(RESULT_NONE);
    expect(w.roles.contactBlocked[0]).toBe(1);
    expect(isEligibleRacer(w, 0)).toBe(false);
    w.tick++;
    w.prevY[0] = eggY + r - 1;
    w.posY[0] = eggY + r + 2; // this step ends outside: cleared, but no score in it
    checkVictory(w);
    expect(w.match.result).toBe(RESULT_NONE);
    expect(w.roles.contactBlocked[0]).toBe(0);
    w.tick++;
    expect(isEligibleRacer(w, 0)).toBe(true);
  });

  it('roleChangeStep and contactBlocked are part of hashRoles (and replay reproduces them)', () => {
    const a = rollback(53).w;
    const b = rollback(53).w;
    expect(hashRoles(a)).toBe(hashRoles(b));
    expect(a.roles.roleChangeStep[0]).toBe(b.roles.roleChangeStep[0]);
    const h = hashRoles(a);
    a.roles.roleChangeStep[0]++;
    expect(hashRoles(a)).not.toBe(h);
    a.roles.roleChangeStep[0]--;
    a.roles.contactBlocked[0] = 1;
    expect(hashRoles(a)).not.toBe(h);
  });
});

describe('A.1.1: morph growth only into free space (one pre-growth snapshot)', () => {
  const slack = ROLES.blocker.contactSlack;
  /** Places the listed units (heading up the channel), morphs them, returns per-step radii. */
  function grow(
    layout: [number, number, number][],
    steps: number,
  ): { w: World; radii: number[][]; bodyBody: number } {
    const w = createMatch(tactical, 4);
    for (const [i, x, y] of layout) placeUnit(w, i, x, y, 0, -1, LANE_CHANNEL, 1);
    const blue = layout.filter(([i]) => i < w.perTeam).map(([i]) => i);
    const red = layout.filter(([i]) => i >= w.perTeam).map(([i]) => i);
    const c: Command[] = [];
    if (blue.length) c.push(cmd(w, CMD_MORPH, blue), cmd(w, CMD_HOLD, blue));
    if (red.length) c.push(cmd(w, CMD_MORPH, red, TEAM_RED), cmd(w, CMD_HOLD, red, TEAM_RED));
    step(w, c);
    const radii: number[][] = [];
    let bodyBody = 0;
    for (let t = 0; t < steps && w.match.result === RESULT_NONE; t++) {
      step(w);
      radii.push(layout.map(([i]) => w.roles.radius[i]));
      for (const [a] of layout)
        for (const [b] of layout) {
          if (a >= b || w.roles.body[a] === 0 || w.roles.body[b] === 0) continue;
          const o =
            w.roles.radius[a] +
            w.roles.radius[b] -
            Math.hypot(w.posX[a] - w.posX[b], w.posY[a] - w.posY[b]);
          bodyBody = Math.max(bodyBody, o);
        }
    }
    return { w, radii, bodyBody };
  }

  for (const [label, second] of [
    ['same team', 1],
    ['opposite teams', -1],
  ] as const) {
    it(`two adjacent morphing units (${label}) never grow into each other and decide symmetrically`, () => {
      const w0 = createMatch(tactical, 4);
      const j = second === 1 ? 1 : w0.perTeam;
      const g = grow(
        [
          [0, 1994, 1500],
          [j, 2006, 1500],
        ],
        40,
      );
      expect(g.bodyBody).toBeLessThanOrEqual(slack + 1e-6);
      for (const [ra, rb] of g.radii) expect(ra).toBe(rb);
    });
  }

  it('three converging units: final geometry stays valid every step', () => {
    const g = grow(
      [
        [0, 2000, 1500],
        [1, 2013, 1500],
        [2, 2006.5, 1511],
      ],
      40,
    );
    expect(g.bodyBody).toBeLessThanOrEqual(slack + 1e-6);
  });

  it('mirrored layouts give mirrored growth decisions; ID order does not matter', () => {
    const w0 = createMatch(tactical, 4);
    const pt = w0.perTeam;
    const W = w0.arena.width;
    const g = grow(
      [
        [0, 1900, 1500],
        [1, 1911, 1503],
        [pt, W - 1900, 1500],
        [pt + 1, W - 1911, 1503],
      ],
      40,
    );
    for (const [a, b, ma, mb] of g.radii) {
      expect(ma).toBe(a);
      expect(mb).toBe(b);
    }
    // Same positions, IDs swapped: the decision follows the geometry, not the ID.
    const h = grow(
      [
        [1, 1900, 1500],
        [0, 1911, 1503],
      ],
      40,
    );
    for (let t = 0; t < h.radii.length; t++) {
      expect(h.radii[t][0]).toBe(g.radii[t][0]);
      expect(h.radii[t][1]).toBe(g.radii[t][1]);
    }
  });
});

describe('A.1.1: rankMorphCandidates equals the original comparator', () => {
  it('seeded candidate sets with ties: identical order and count', () => {
    const w = createMatch(tactical, 3);
    const pt = w.perTeam;
    let h = 99;
    const rnd = () => (h = (Math.imul(h, 1103515245) + 12345) >>> 0) / 4294967296;
    for (let trial = 0; trial < 50; trial++) {
      const m = 1 + Math.floor(rnd() * pt);
      const slots = Math.floor(rnd() * (m + 2));
      const ids = new Int32Array(pt);
      const keys = new Float64Array(pt);
      const pool = range(0, w.capacity);
      for (let k = 0; k < m; k++) {
        const pick = Math.floor(rnd() * pool.length);
        ids[k] = pool.splice(pick, 1)[0];
        keys[k] = Math.floor(rnd() * 8) * 1000; // many ties
      }
      // The pre-A.1.1 implementation (Array.sort, stable).
      const key = (i: number) => hash32(i >= pt ? i - pt : i);
      const order = Array.from({ length: m }, (_, k) => k);
      order.sort((a, b) => keys[b] - keys[a] || key(ids[a]) - key(ids[b]));
      const want =
        m > slots ? order.slice(0, slots).map((k) => ids[k]) : Array.from(ids.slice(0, m));
      const take = rankMorphCandidates(w, ids, keys, m, slots);
      expect(take).toBe(Math.min(m, slots));
      expect(Array.from(ids.slice(0, take))).toEqual(want);
    }
  });
});
