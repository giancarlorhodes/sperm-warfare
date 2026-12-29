import { describe, expect, it } from 'vitest';
import { buildMatchConfig, MATCH_RULES } from '../../src/config';
import { CommandLog, replay } from '../../src/loop/recorder';
import { CommandQueue } from '../../src/input/command-queue';
import {
  CMD_MOVE,
  CMD_RESUME,
  createMatch,
  hashOrders,
  hashResult,
  hashWorld,
  normalizeIds,
  ORDER_MOVE,
  ORDER_NONE,
  OUTCOME_CANCELLED,
  OUTCOME_INVALID,
  OUTCOME_SUPERSEDED,
  resetMatch,
  RESULT_BLUE,
  step,
  TEAM_BLUE,
  TEAM_RED,
  type Command,
  type World,
} from '../../src/sim';

const config = buildMatchConfig('reference', 'scaled', { rules: MATCH_RULES, perTeam: 150 });

let seq = 0;
function cmd(
  world: World,
  kind: typeof CMD_MOVE | typeof CMD_RESUME,
  ids: number[],
  x = 2000,
  y = 1500,
  extra: Partial<Command> = {},
): Command {
  return {
    tick: world.tick,
    seq: ++seq,
    team: TEAM_BLUE,
    kind,
    ids: Int32Array.from(ids),
    x,
    y,
    ...extra,
  };
}

describe('commands', () => {
  it('apply on the tick they are stamped for, before movement', () => {
    const w = createMatch(config, 3);
    const c = cmd(w, CMD_MOVE, [0, 1, 2]);
    step(w, [c]);
    expect(w.orders.order[0]).toBe(ORDER_MOVE);
    expect(w.orders.orderTick[0]).toBe(0);
    expect(w.orders.commandsApplied).toBe(1);
  });

  it('ignores (and counts) commands stamped for another tick', () => {
    const w = createMatch(config, 3);
    step(w, [cmd(w, CMD_MOVE, [0], 2000, 1500, { tick: 5 })]);
    expect(w.orders.order[0]).toBe(ORDER_NONE);
    expect(w.orders.commandsRejected).toBe(1);
  });

  it('applies same-tick commands in seq order, so the later one wins whatever the array order', () => {
    const w = createMatch(config, 3);
    // Both targets are open water, so neither is projected.
    const early = cmd(w, CMD_MOVE, [0, 1], 600, 900);
    const late = cmd(w, CMD_MOVE, [1], 2000, 1500);
    step(w, [late, early]);
    expect(w.orders.groupX[w.orders.group[1]]).toBeCloseTo(2000, 0);
    expect(w.orders.groupX[w.orders.group[0]]).toBeCloseTo(600, 0);
    expect(w.orders.outcomes[OUTCOME_SUPERSEDED]).toBe(1);
  });

  it('leaves units that are not in a command with their existing orders', () => {
    const w = createMatch(config, 3);
    step(w, [cmd(w, CMD_MOVE, [0, 1], 1500, 1000)]);
    const g0 = w.orders.group[0];
    step(w, [cmd(w, CMD_MOVE, [1], 2500, 1000)]);
    expect(w.orders.group[0]).toBe(g0);
    expect(w.orders.order[0]).toBe(ORDER_MOVE);
  });

  it('can never order enemy units, and drops invalid IDs safely', () => {
    const w = createMatch(config, 3);
    const red = w.perTeam + 4;
    step(w, [cmd(w, CMD_MOVE, [red, -1, 99999, 2])]);
    expect(w.orders.order[red]).toBe(ORDER_NONE);
    expect(w.orders.order[2]).toBe(ORDER_MOVE);
    expect(w.orders.outcomes[OUTCOME_INVALID]).toBe(3);
    // A Red-team command cannot move Blue units either.
    step(w, [cmd(w, CMD_MOVE, [5], 2000, 1500, { team: TEAM_RED })]);
    expect(w.orders.order[5]).toBe(ORDER_NONE);
  });

  it('rejects non-finite targets, unknown teams and kinds', () => {
    const w = createMatch(config, 3);
    step(w, [
      cmd(w, CMD_MOVE, [0], NaN, 100),
      cmd(w, CMD_MOVE, [0], 100, Infinity),
      cmd(w, CMD_MOVE, [0], 100, 100, { team: 7 }),
      cmd(w, CMD_MOVE, [0], 100, 100, { kind: 9 as typeof CMD_MOVE }),
    ]);
    expect(w.orders.order[0]).toBe(ORDER_NONE);
    expect(w.orders.commandsRejected).toBe(4);
  });

  it('are rejected entirely in simulation (demo) mode', () => {
    const w = createMatch(buildMatchConfig('reference', 'scaled', { perTeam: 150 }), 3);
    step(w, [cmd(w, CMD_MOVE, [0])]);
    expect(w.orders.order[0]).toBe(ORDER_NONE);
    expect(w.orders.commandsRejected).toBe(1);
  });

  it('are rejected once the match is decided, and step() then freezes the world', () => {
    const w = createMatch(config, 3);
    w.match.result = RESULT_BLUE; // test setup: a decided match
    const before = hashWorld(w);
    step(w, [cmd(w, CMD_MOVE, [0])]);
    expect(w.orders.order[0]).toBe(ORDER_NONE);
    expect(hashWorld(w)).toBe(before);
  });

  it('RESUME cancels a Move order (CANCELLED) and leaves autonomous units unchanged', () => {
    const w = createMatch(config, 3);
    step(w, [cmd(w, CMD_MOVE, [0])]);
    const lane1 = w.lane[1];
    step(w, [cmd(w, CMD_RESUME, [0, 1])]);
    expect(w.orders.order[0]).toBe(ORDER_NONE);
    expect(w.orders.outcomes[OUTCOME_CANCELLED]).toBe(1);
    expect(w.lane[1]).toBe(lane1);
    expect(w.orders.active).toBe(0);
  });

  it('normalises IDs deterministically (ascending, unique)', () => {
    const ids = Int32Array.from([5, 3, 5, 1, 3]);
    const n = normalizeIds(ids);
    expect(Array.from(ids.subarray(0, n))).toEqual([1, 3, 5]);
    const w = createMatch(config, 3);
    step(w, [cmd(w, CMD_MOVE, [3, 3, 1])]);
    expect(w.orders.groupMembers[w.orders.group[1]]).toBe(2);
  });
});

describe('command queue (app side)', () => {
  it('snapshots IDs at issue time (later selection changes do not alter commands)', () => {
    const log = new CommandLog(10);
    const q = new CommandQueue(TEAM_BLUE, log);
    const sel = Int32Array.from([4, 2, 2]);
    const c = q.issueMove(0, sel, 10, 10)!;
    sel[0] = 99;
    expect(Array.from(c.ids)).toEqual([2, 4]);
    expect(c.team).toBe(TEAM_BLUE);
  });

  it('holds commands while paused and hands them to the next step, then records them', () => {
    const log = new CommandLog(10);
    const q = new CommandQueue(TEAM_BLUE, log);
    q.issueMove(7, Int32Array.from([1]), 0, 0);
    q.issueResume(7, Int32Array.from([1]));
    expect(q.pending.length).toBe(2);
    const taken = q.take(7);
    expect(taken.map((c) => c.seq)).toEqual([1, 2]);
    expect(q.pending.length).toBe(0);
    expect(log.length).toBe(2);
  });

  it('clear() resets pending commands and the sequence counter', () => {
    const q = new CommandQueue(TEAM_BLUE, new CommandLog(10));
    q.issueMove(0, Int32Array.from([1]), 0, 0);
    q.clear();
    expect(q.pending.length).toBe(0);
    expect(q.issueMove(0, Int32Array.from([1]), 0, 0)!.seq).toBe(1);
  });

  it('marks a full log incomplete, and replay refuses it', () => {
    const log = new CommandLog(1);
    const q = new CommandQueue(TEAM_BLUE, log);
    q.issueMove(0, Int32Array.from([1]), 0, 0);
    q.issueMove(0, Int32Array.from([2]), 0, 0);
    q.take(0);
    expect(log.complete).toBe(false);
    expect(log.length).toBe(1);
    expect(() => replay(config, 3, log, 10)).toThrow(/incomplete/);
    log.clear();
    expect(log.complete).toBe(true);
  });
});

describe('replay', () => {
  it('reproduces every hash from the config, seed and command log', () => {
    const log = new CommandLog(100);
    const q = new CommandQueue(TEAM_BLUE, log);
    const live = createMatch(config, 11);
    const plan: Record<number, () => void> = {
      0: () => q.issueMove(0, Int32Array.from([0, 1, 2, 3, 4, 5]), 2000, 1600),
      40: () => q.issueMove(40, Int32Array.from([3, 4, 9]), 1200, 900),
      41: () => q.issueResume(41, Int32Array.from([0, 1])),
      90: () => q.issueMove(90, Int32Array.from([10, 11, 12]), 3000, 700),
    };
    const hashes: number[] = [];
    for (let t = 0; t < 200; t++) {
      plan[live.tick]?.();
      step(live, q.take(live.tick));
      if (live.tick % 25 === 0) hashes.push(hashWorld(live) ^ hashOrders(live) ^ hashResult(live));
    }
    const again = createMatch(config, 11);
    const replayed: number[] = [];
    for (let t = 0; t < 200; t += 25) {
      const w = replay(config, 11, log, t + 25);
      replayed.push(hashWorld(w) ^ hashOrders(w) ^ hashResult(w));
    }
    expect(replayed).toEqual(hashes);
    expect(again.tick).toBe(0);
  });

  it('resetMatch clears all order, group and result state (matches a fresh world)', () => {
    const w = createMatch(config, 5);
    step(w, [cmd(w, CMD_MOVE, [0, 1, 2])]);
    for (let t = 0; t < 30; t++) step(w);
    resetMatch(w, 8);
    const fresh = createMatch(config, 8);
    expect(hashWorld(w)).toBe(hashWorld(fresh));
    expect(hashOrders(w)).toBe(hashOrders(fresh));
    expect(hashResult(w)).toBe(hashResult(fresh));
  });
});
