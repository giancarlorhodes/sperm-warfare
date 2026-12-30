/**
 * Phase 1C.1A.3 Corrective Checkpoint A.1 (Codex review A4, decisions U1, U5):
 * blocked episodes, measured forward passage, Hold boundaries and braking,
 * station-keeping vs Hold, and STUCK -> RECOVER coexisting with anti-lockdown.
 * Seeded, tick-based; unit-level tests place units directly (bench helpers).
 */
import { describe, expect, it } from 'vitest';
import { buildMatchConfig, MATCH_RULES, ROLES } from '../../src/config';
import { LANE_CHANNEL } from '../../src/config/arena';
import {
  CMD_HOLD,
  CMD_MORPH,
  CMD_MOVE,
  CMD_RESUME,
  createMatch,
  NO_STEP,
  obstructsAt,
  ORDER_HOLD,
  ORDER_NONE,
  ORDER_RECOVER,
  REJECT_COOLDOWN,
  RESULT_NONE,
  step,
  TEAM_BLUE,
  type Command,
  type CommandKind,
  type World,
} from '../../src/sim';
import { placeUnit } from '../../bench/scenarios';

const tactical = buildMatchConfig('tactical', 'scaled', { rules: MATCH_RULES });
const RATE = tactical.sim.tickRate;
const AL = ROLES.antiLockdown;
/** One full episode, the squeeze-through window and the grace gap (ticks). */
const EPISODE_BOUND = (AL.pinSeconds + AL.passSeconds) * RATE + AL.pinGraceTicks;
const HOLD_T = ROLES.hold.seconds * RATE;
const COOL_T = ROLES.hold.cooldownSeconds * RATE;

let seq = 0;
function cmd(w: World, kind: CommandKind, ids: number[], team = TEAM_BLUE, x = 0, y = 0): Command {
  return { tick: w.tick, seq: ++seq, team, kind, ids: Int32Array.from(ids), x, y };
}
const range = (a: number, b: number) => Array.from({ length: b - a }, (_, k) => a + k);
function runTo(w: World, tick: number): void {
  while (w.tick < tick && w.match.result === RESULT_NONE) step(w);
}

interface WallRun {
  readonly w: World;
  /** First Red crossing of the wall line. */
  readonly first: number;
  /** Red Racers that had a blocked episode / passed the wall afterwards. */
  readonly blocked: number;
  readonly passed: number;
  /**
   * A.1.2 (R7) classification of every BLOCKED Red Racer at match end:
   * passed (crossed the wall line), waiting (still behind the wall, blocked
   * within the anti-lockdown bound when the match ended - not a failure),
   * trapped (behind the wall, blocked longer than the bound - a failure) or
   * elsewhere (no longer behind the wall without crossing it, e.g. scored or
   * steered away). blocked = passed + waiting + trapped + elsewhere.
   */
  readonly waiting: number;
  readonly trapped: number;
  readonly elsewhere: number;
  /** Red Racers never blocked that did not cross the wall line either. */
  readonly incomplete: number;
  /** Longest first-episode -> passage time of any Red Racer (ticks). */
  readonly worstPassage: number;
  /** Largest drift of a wall Blocker from where it stood when the wall formed. */
  readonly maxDrift: number;
  /** Most separate RECOVER entries of any Red Racer. */
  readonly maxRecoverEntries: number;
}

/** A Blue wall of n Blockers across the channel at y = 1500; Red races (or is ordered) up it. */
function wall(n: number, hold: boolean, moveRed: boolean): WallRun {
  const w = createMatch(tactical, 20261221);
  const ids = range(0, n);
  for (const i of ids) placeUnit(w, i, 1940 + (120 * (i + 0.5)) / n, 1500, 0, -1, LANE_CHANNEL, 1);
  step(w, n > 0 ? [cmd(w, CMD_MORPH, ids)] : []);
  runTo(w, 200);
  const cmds: Command[] = [];
  if (n > 0 && hold) cmds.push(cmd(w, CMD_HOLD, ids));
  if (moveRed) cmds.push(cmd(w, CMD_MOVE, range(w.perTeam, w.capacity), 1, 2000, 1300));
  step(w, cmds);
  const ax = ids.map((i) => w.posX[i]);
  const ay = ids.map((i) => w.posY[i]);
  const firstBlock = new Int32Array(w.capacity).fill(-1);
  const cross = new Int32Array(w.capacity).fill(-1);
  const recover = new Int32Array(w.capacity);
  const wasRecover = new Uint8Array(w.capacity);
  let maxDrift = 0;
  let first = Infinity;
  while (w.tick < 700 && w.match.result === RESULT_NONE) {
    step(w);
    for (let k = 0; k < n; k++) {
      maxDrift = Math.max(maxDrift, Math.hypot(w.posX[k] - ax[k], w.posY[k] - ay[k]));
    }
    for (let i = w.perTeam; i < w.capacity; i++) {
      if (firstBlock[i] < 0 && w.roles.blockedSince[i] !== NO_STEP) firstBlock[i] = w.tick;
      if (cross[i] < 0 && Math.abs(w.posX[i] - 2000) < 75 && w.posY[i] < 1480) {
        cross[i] = w.tick;
        first = Math.min(first, w.tick);
      }
      const rec = w.orders.order[i] === ORDER_RECOVER ? 1 : 0;
      if (rec === 1 && wasRecover[i] === 0) recover[i]++;
      wasRecover[i] = rec;
    }
  }
  let blocked = 0;
  let passed = 0;
  let trapped = 0;
  let waiting = 0;
  let elsewhere = 0;
  let incomplete = 0;
  let worstPassage = 0;
  let maxRecoverEntries = 0;
  for (let i = w.perTeam; i < w.capacity; i++) {
    maxRecoverEntries = Math.max(maxRecoverEntries, recover[i]);
    if (firstBlock[i] < 0) {
      if (cross[i] < 0) incomplete++;
      continue;
    }
    blocked++;
    if (cross[i] >= 0) {
      passed++;
      worstPassage = Math.max(worstPassage, cross[i] - firstBlock[i]);
    } else if (w.state[i] === 0 && w.posY[i] > 1500 && Math.abs(w.posX[i] - 2000) < 75) {
      // Trapped = still behind the wall after longer than the anti-lockdown
      // bound. A Racer whose current episode began less than one bound before
      // the match ended was still legitimately waiting (A.1.1: e.g. Red units
      // blocked for 53 and 32 ticks when Blue won at tick 462).
      if (w.roles.blockedSince[i] === NO_STEP || w.tick - w.roles.blockedSince[i] > EPISODE_BOUND) {
        trapped++;
      } else waiting++;
    } else elsewhere++;
  }
  return {
    w,
    first,
    blocked,
    passed,
    waiting,
    trapped,
    elsewhere,
    incomplete,
    worstPassage,
    maxDrift,
    maxRecoverEntries,
  };
}

describe('A4: blocked episodes and measured forward passage (U5)', () => {
  it('a held wall delays Red; blocked Racers pass or are still waiting within the bound; episodes stay bounded', () => {
    const control = wall(0, false, false);
    const held = wall(7, true, false);
    expect(control.blocked).toBe(0);
    expect(held.first - control.first).toBeGreaterThanOrEqual(20);
    // A.1.2 (approved): the held wall keeps >= 90% of the A.1.1 delay (286 - 237 = 49 ticks).
    expect(held.first - control.first).toBeGreaterThanOrEqual(0.9 * (286 - 237));
    expect(held.blocked).toBeGreaterThan(0);
    expect(held.trapped).toBe(0);
    expect(held.passed + held.waiting + held.trapped + held.elsewhere).toBe(held.blocked);
    // Ordinary valid wall contact never escalates to emergency passage.
    expect(held.w.roles.emergencyGrants).toBe(0);
    // Enclosure episodes open only on genuine unresolved hard steps.
    expect(held.w.roles.encActive + held.w.roles.encEscapes).toBeLessThanOrEqual(
      held.w.roles.contactUnresolved,
    );
    expect(held.w.roles.maxBlockedTicks).toBeLessThanOrEqual(EPISODE_BOUND);
    expect(held.w.roles.passGrants).toBeGreaterThan(0);
    // Measured passage (first episode -> past the wall) may span several
    // episodes with real progress in between; regression guard: two bounds.
    expect(held.worstPassage).toBeLessThanOrEqual(2 * EPISODE_BOUND);
  });

  it('a holding Racer is never in an episode, even pressed against a Blocker', () => {
    const w = createMatch(tactical, 5);
    placeUnit(w, 0, 2000, 1500, 0, -1, LANE_CHANNEL, 1);
    placeUnit(w, w.perTeam, 2000, 1516, 0, -1, LANE_CHANNEL, 1);
    step(w, [cmd(w, CMD_MORPH, [0]), cmd(w, CMD_HOLD, [0])]);
    runTo(w, 35);
    step(w, [cmd(w, CMD_HOLD, [w.perTeam], 1)]);
    for (let t = 0; t < 60; t++) {
      step(w);
      expect(w.orders.order[w.perTeam]).toBe(ORDER_HOLD);
      expect(w.roles.blockedSince[w.perTeam]).toBe(NO_STEP);
      expect(w.roles.epStart[w.perTeam]).toBe(NO_STEP);
    }
  });
});

describe('A4: station-keeping vs Hold under identical traffic', () => {
  it('a holding wall delays more and drifts less than the same wall station-keeping', () => {
    const control = wall(0, false, false);
    const station = wall(7, false, false);
    const held = wall(7, true, false);
    expect(held.first).toBeGreaterThan(station.first);
    expect(station.first).toBeGreaterThan(control.first);
    expect(station.passed + station.waiting + station.trapped + station.elsewhere).toBe(
      station.blocked,
    );
    expect(station.w.roles.emergencyGrants).toBe(0);
    expect(held.maxDrift).toBeLessThan(station.maxDrift);
    expect(station.trapped).toBe(0);
    expect(station.w.roles.maxBlockedTicks).toBeLessThanOrEqual(EPISODE_BOUND);
  });
});

describe('A4/U1: STUCK -> RECOVER is kept and does not defeat anti-lockdown', () => {
  it('Move-ordered Racers through a held wall all pass, with no recover cycling', () => {
    const r = wall(7, true, true);
    expect(r.blocked).toBeGreaterThan(0);
    expect(r.trapped).toBe(0);
    expect(r.w.roles.emergencyGrants).toBe(0);
    expect(r.passed).toBe(r.blocked);
    expect(r.w.roles.maxBlockedTicks).toBeLessThanOrEqual(EPISODE_BOUND);
    expect(r.worstPassage).toBeLessThanOrEqual(2 * EPISODE_BOUND);
    // No Move -> STUCK -> RECOVER -> contact -> STUCK loop.
    expect(r.maxRecoverEntries).toBeLessThanOrEqual(1);
  });
});

describe('A4: Hold boundaries after a cancel (30 Hz)', () => {
  for (const [name, cancel] of [
    ['H -> Move -> H', CMD_MOVE],
    ['H -> A (Resume) -> H', CMD_RESUME],
  ] as const) {
    it(`${name}: cancel at c -> Hold rejected at c+149, accepted at c+150`, () => {
      const w = createMatch(tactical, 31);
      step(w, [cmd(w, CMD_HOLD, [0])]);
      runTo(w, 40);
      const c = w.tick;
      step(w, [cmd(w, cancel, [0], TEAM_BLUE, 1500, 1500)]);
      expect(w.orders.order[0]).not.toBe(ORDER_HOLD);
      runTo(w, c + COOL_T - 1);
      step(w, [cmd(w, CMD_HOLD, [0])]);
      expect(w.orders.order[0]).not.toBe(ORDER_HOLD);
      expect(w.roles.holdRejected[REJECT_COOLDOWN]).toBe(1);
      step(w, [cmd(w, CMD_HOLD, [0])]);
      expect(w.orders.order[0]).toBe(ORDER_HOLD);
    });
  }

  it('repeated Holds: at most one hold period per hold + cooldown cycle', () => {
    // 1 s Hold and 1 s cooldown, so four cycles finish before any contact.
    const short = buildMatchConfig('tactical', 'scaled', {
      rules: MATCH_RULES,
      roles: { ...ROLES, hold: { ...ROLES.hold, seconds: 1, cooldownSeconds: 1 } },
    });
    const w = createMatch(short, 32);
    const accepted: number[] = [];
    const end = 4 * 2 * RATE;
    while (w.tick < end && w.match.result === RESULT_NONE) {
      // Press H every tick: only the cooldown decides when it is accepted.
      const before = w.roles.holdAccepted[TEAM_BLUE];
      const t = w.tick;
      step(w, [cmd(w, CMD_HOLD, [0])]);
      if (w.roles.holdAccepted[TEAM_BLUE] > before) accepted.push(t);
    }
    expect(w.tick).toBe(end);
    // Hold at a, natural expiry inside step a + RATE - 1, next accepted at a + 2 * RATE.
    expect(accepted).toEqual([0, 2 * RATE, 4 * RATE, 6 * RATE]);
    expect(w.roles.holdExpired[TEAM_BLUE]).toBe(4);
    expect(w.orders.order[0]).toBe(ORDER_NONE);
  });
});

describe('A4: Hold braking bounds', () => {
  it('overshoot <= 40 wu, inside the deadband within 3 s and staying there', () => {
    for (const unit of [3, 17, 44]) {
      const w = createMatch(tactical, 10);
      runTo(w, 40);
      const ax = w.posX[unit];
      const ay = w.posY[unit];
      step(w, [cmd(w, CMD_HOLD, [unit])]);
      let over = 0;
      let settledFrom = -1;
      for (let t = 1; t < HOLD_T - 1; t++) {
        step(w);
        const d = Math.hypot(w.posX[unit] - ax, w.posY[unit] - ay);
        over = Math.max(over, d);
        if (d <= ROLES.hold.deadband + 1) {
          if (settledFrom < 0) settledFrom = t;
        } else if (t > 3 * RATE) settledFrom = -1;
      }
      expect(over).toBeLessThanOrEqual(40);
      expect(settledFrom).toBeGreaterThan(0);
      expect(settledFrom).toBeLessThanOrEqual(3 * RATE);
    }
  });
});

describe('A.1.1: exact anti-lockdown pass duration and step-exact audit eligibility', () => {
  it('a pass granted in step t is soft for steps t+1 ... t+passTicks exactly', () => {
    const w = createMatch(tactical, 20261221);
    const ids = range(0, 7);
    for (const i of ids)
      placeUnit(w, i, 1940 + (120 * (i + 0.5)) / 7, 1500, 0, -1, LANE_CHANNEL, 1);
    step(w, [cmd(w, CMD_MORPH, ids)]);
    runTo(w, 200);
    step(w, [cmd(w, CMD_HOLD, ids)]);
    const passTicks = AL.passSeconds * RATE;
    const before = new Int32Array(w.capacity);
    let checked = 0;
    while (w.tick < 700 && w.match.result === RESULT_NONE && checked < 3) {
      before.set(w.roles.passUntil);
      const t = w.tick; // index of the step about to run
      step(w);
      for (let u = 0; u < w.capacity; u++) {
        if (w.roles.passUntil[u] === before[u]) continue;
        // Granted in step t. A wall Blocker s (Blue) and the Red Racer u.
        const s = ids[0];
        expect(w.roles.passUntil[u] - (t + 1)).toBe(passTicks);
        expect(obstructsAt(w, s, u, t)).toBe(true);
        expect(obstructsAt(w, s, u, t + 1)).toBe(false);
        expect(obstructsAt(w, s, u, t + passTicks)).toBe(false);
        expect(obstructsAt(w, s, u, t + passTicks + 1)).toBe(true);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
});
