/**
 * Phase 1C.1A.3 Corrective Checkpoint A.1.2: emergency passage for genuinely
 * enclosed Racers (human-approved Alternative A, five ticks; Codex A12-01,
 * A12-02; human decision HD-R3 for held Racers). Unit-level: units may be
 * placed directly.
 *
 * Fixture: three completed Blue Blockers placed on a ring of radius D around a
 * Red Racer (120 degrees apart, 20.8 wu between Blocker centres at D = 12, so
 * the Blockers do not touch each other, while each overlaps the Racer by
 * 3 wu > contactSlack). No back-off or separation candidate resolves it.
 */
import { describe, expect, it } from 'vitest';
import { buildMatchConfig, MATCH_RULES, ROLES } from '../../src/config';
import { LANE_CHANNEL } from '../../src/config/arena';
import {
  CMD_HOLD,
  CMD_MORPH,
  CMD_MOVE,
  createMatch,
  ENC_ACTIVE,
  ENC_EXHAUSTED,
  ENC_NONE,
  hashOrders,
  hashRoles,
  obstructsAt,
  ORDER_HOLD,
  PASS_EMERGENCY,
  PASS_NORMAL,
  physicallyClear,
  rebuildGrid,
  resetMatch,
  step,
  TEAM_BLUE,
  TEAM_RED,
  updateEmergency,
  type Command,
  type CommandKind,
  type World,
} from '../../src/sim';
import { placeUnit } from '../../bench/scenarios';
import { runEnclosureTrial } from '../../bench/enclosure';

const tactical = buildMatchConfig('tactical', 'scaled', { rules: MATCH_RULES });
const AL = ROLES.antiLockdown;
const PASS = AL.passSeconds * tactical.sim.tickRate;
const TRIGGER = AL.emergencyUnresolvedTicks;
const SLACK = ROLES.blocker.contactSlack;

let seq = 0;
function cmd(w: World, kind: CommandKind, ids: number[], team: number, x = 0, y = 0): Command {
  return { tick: w.tick, seq: ++seq, team, kind, ids: Int32Array.from(ids), x, y };
}

interface Ring {
  readonly w: World;
  /** The enclosed Racer and the ring bodies. */
  readonly u: number;
  readonly ring: readonly number[];
}

/**
 * Builds the ring: `bodyTeam` morphs three units in open water, they complete,
 * then they are placed on the ring and hold; the enclosed Racer of the other
 * team is placed at the centre (optionally holding too).
 */
function ring(D = 12, holdRacer = false, bodyTeam = TEAM_BLUE, phase = 0): Ring {
  const w = createMatch(tactical, 20261221);
  const pt = w.perTeam;
  const base = bodyTeam === TEAM_BLUE ? 0 : pt;
  const ids = [base, base + 1, base + 2];
  const mx = (x: number) => (bodyTeam === TEAM_BLUE ? x : 4000 - x);
  ids.forEach((i, k) => placeUnit(w, i, mx(1960 + k * 30), 1500, 0, -1, LANE_CHANNEL, 1));
  step(w, [cmd(w, CMD_MORPH, ids, bodyTeam)]);
  for (let t = 0; t < 31; t++) step(w);
  ids.forEach((i, k) => {
    const a = Math.PI / 2 + phase + (k * 2 * Math.PI) / 3;
    placeUnit(w, i, mx(2000 + D * Math.cos(a)), 1500 - D * Math.sin(a), 0, -1, LANE_CHANNEL, 1);
  });
  const u = bodyTeam === TEAM_BLUE ? pt : 0;
  placeUnit(w, u, mx(2000), 1500, 0, -1, LANE_CHANNEL, 1);
  const otherTeam = bodyTeam === TEAM_BLUE ? TEAM_RED : TEAM_BLUE;
  const cmds = [cmd(w, CMD_HOLD, ids, bodyTeam)];
  if (holdRacer) cmds.push(cmd(w, CMD_HOLD, [u], otherTeam));
  step(w, cmds);
  return { w, u, ring: ids };
}

/** Brute-force physical clearance of Racer u (all relevant bodies, stored positions). */
function bruteClear(w: World, u: number): boolean {
  for (let s = 0; s < w.capacity; s++) {
    if (w.roles.body[s] === 0 || w.alive[s] === 0 || w.state[s] !== 0) continue;
    if (!ROLES.blocker.obstructsFriendly && w.team[s] === w.team[u]) continue;
    const o =
      w.roles.radius[s] +
      w.roles.radius[u] -
      Math.hypot(w.posX[s] - w.posX[u], w.posY[s] - w.posY[u]);
    if (o > SLACK) return false;
  }
  return true;
}

interface Trace {
  /** Per step index t (world.tick - 1 after the step): unresolved run, episode state, soft? */
  readonly k: number[];
  readonly enc: number[];
  readonly soft: number[];
  readonly step0: number;
}

function trace(f: Ring, steps: number, check?: (t: number) => void): Trace {
  const { w, u, ring: ids } = f;
  const k: number[] = [];
  const enc: number[] = [];
  const soft: number[] = [];
  const step0 = w.tick;
  for (let n = 0; n < steps; n++) {
    step(w);
    const t = w.tick - 1;
    k.push(w.roles.unresolvedTicks[u]);
    enc.push(w.roles.encState[u]);
    soft.push(obstructsAt(w, ids[0], u, t) ? 0 : 1);
    check?.(t);
  }
  return { k, enc, soft, step0 };
}

describe('A.1.2 emergency passage: timing (five consecutive unresolved hard steps)', () => {
  it('steps 1-4 stay hard with no grant; the 5th is hard and flagged; passage is exactly the next 30 steps', () => {
    const f = ring();
    const { w, u } = f;
    // The placement step (Hold issued, ring in place) is unresolved step 1.
    expect(w.roles.unresolvedTicks[u]).toBe(1);
    expect(w.roles.emergCount[u]).toBe(0);
    let grantStep = -1;
    const tr = trace(f, 80, (t) => {
      if (grantStep < 0 && w.roles.emergCount[u] === 1) grantStep = t;
    });
    const i5 = tr.k.indexOf(TRIGGER);
    expect(i5).toBe(TRIGGER - 2);
    // The run 2..5 inside the trace is consecutive and hard (the step's own rule).
    for (let n = 0; n < TRIGGER - 1; n++) {
      expect(tr.k[i5 - n]).toBe(TRIGGER - n);
      expect(tr.soft[i5 - n]).toBe(0);
    }
    const t5 = tr.step0 + i5;
    // Granted at the end of the 5th step, never earlier.
    expect(grantStep).toBe(t5);
    // Soft for exactly steps t5+1 ... t5+30 (unless the episode re-arms, it does not here).
    for (let n = 1; n <= PASS; n++) expect(tr.soft[i5 + n]).toBe(1);
    expect(tr.soft[i5 + PASS + 1]).toBe(0);
    expect(w.roles.emergencyGrants).toBe(1);
    expect(w.roles.emergencyDenied).toBe(0);
  });

  it('the episode stays open through the soft window and closes only on verified physical clearance', () => {
    const f = ring();
    const { w, u } = f;
    let closedAt = -1;
    let prevEnc = ENC_NONE;
    trace(f, 80, (t) => {
      const enc = w.roles.encState[u];
      // updateEmergency's grid query equals brute force on the final stored geometry.
      expect(physicallyClear(w, u)).toBe(bruteClear(w, u));
      if (enc !== ENC_NONE) expect(bruteClear(w, u)).toBe(false);
      if (prevEnc !== ENC_NONE && enc === ENC_NONE) {
        closedAt = t;
        expect(bruteClear(w, u)).toBe(true);
      }
      prevEnc = enc;
    });
    expect(closedAt).toBeGreaterThan(0);
    expect(w.roles.encEscapes).toBe(1);
    expect(w.roles.encActive).toBe(0);
    expect(w.roles.emergCount[u]).toBe(0);
  });
});

describe('A.1.2 emergency passage: held Racers (HD-R3)', () => {
  it('Hold order, expiry and cooldown are untouched; the anchor moves once, to where it escaped', () => {
    const f = ring(12, true);
    const { w, u } = f;
    const holdUntil = w.orders.holdUntil[u];
    const ax = w.orders.slotX[u];
    const ay = w.orders.slotY[u];
    let escapedAt = -1;
    let ex = 0;
    let ey = 0;
    let moves = 0;
    let lastX = ax;
    let lastY = ay;
    trace(f, holdUntil - w.tick + 2, (t) => {
      if (w.orders.order[u] === ORDER_HOLD) expect(w.orders.holdUntil[u]).toBe(holdUntil);
      if (w.orders.slotX[u] !== lastX || w.orders.slotY[u] !== lastY) {
        moves++;
        lastX = w.orders.slotX[u];
        lastY = w.orders.slotY[u];
      }
      if (escapedAt < 0 && w.roles.encEscapes === 1) {
        escapedAt = t;
        ex = w.posX[u];
        ey = w.posY[u];
      }
    });
    expect(escapedAt).toBeGreaterThan(0);
    expect(w.roles.emergencyReanchors).toBe(1);
    expect(moves).toBe(1);
    expect(lastX).toBe(ex);
    expect(lastY).toBe(ey);
    // Not extended: the Hold ended at its original time.
    expect(w.tick).toBeGreaterThan(holdUntil);
    expect(w.orders.order[u]).not.toBe(ORDER_HOLD);
  });

  it('a held Racer is never re-anchored if a Move replaced its Hold before it escaped', () => {
    const f = ring(12, true);
    const { w, u } = f;
    // Run to the grant, then order the Racer away (Move cancels the Hold).
    while (w.roles.emergCount[u] === 0 && w.tick < 200) step(w);
    expect(w.roles.emergCount[u]).toBe(1);
    step(w, [cmd(w, CMD_MOVE, [u], TEAM_RED, 2000, 1300)]);
    expect(w.orders.order[u]).not.toBe(ORDER_HOLD);
    for (let n = 0; n < 60; n++) step(w);
    expect(w.roles.encEscapes).toBe(1);
    expect(w.roles.emergencyReanchors).toBe(0);
  });
});

describe('A.1.2 emergency passage: episode budget and normal anti-lockdown (A12-01)', () => {
  /** A Racer of the ring, at a step boundary, with the episode state set directly. */
  function armed(): Ring {
    const f = ring();
    while (f.w.roles.unresolvedTicks[f.u] < TRIGGER - 1 && f.w.tick < 200) step(f.w);
    rebuildGrid(f.w);
    return f;
  }

  it('a second grant is allowed in the same episode; a third is denied and the Racer stays hard', () => {
    const { w, u } = armed();
    const r = w.roles;
    r.unresolvedTicks[u] = TRIGGER;
    r.encState[u] = ENC_ACTIVE;
    r.emergCount[u] = 1; // one grant already used in this episode
    updateEmergency(w);
    expect(r.emergCount[u]).toBe(2);
    expect(r.passKind[u]).toBe(PASS_EMERGENCY);
    expect(r.passFrom[u]).toBe(w.tick + 1);
    expect(r.passUntil[u]).toBe(w.tick + 1 + PASS);
    // Budget spent: the next request (still enclosed, k = 5 again) is denied.
    r.passFrom[u] = 0;
    r.passUntil[u] = 0;
    updateEmergency(w);
    expect(r.encState[u]).toBe(ENC_EXHAUSTED);
    expect(r.emergencyDenied).toBe(1);
    expect(r.passUntil[u]).toBe(0);
    // Repeated requests while exhausted are not re-counted and grant nothing.
    updateEmergency(w);
    expect(r.emergencyDenied).toBe(1);
    expect(r.passUntil[u]).toBe(0);
  });

  it('a temporarily resolved hard step does not reset the budget; only physical clearance does', () => {
    const { w, u } = armed();
    const r = w.roles;
    r.encState[u] = ENC_ACTIVE;
    r.emergCount[u] = 2;
    r.unresolvedTicks[u] = 0; // a hard step happened to resolve: still physically overlapping
    updateEmergency(w);
    expect(r.encState[u]).toBe(ENC_ACTIVE);
    expect(r.emergCount[u]).toBe(2);
    // Genuine clearance: move the Racer well away from every body.
    w.posX[u] = 2300;
    w.posY[u] = 1500;
    rebuildGrid(w);
    updateEmergency(w);
    expect(r.encState[u]).toBe(ENC_NONE);
    expect(r.emergCount[u]).toBe(0);
  });

  it('a normal anti-lockdown window due in the same step is superseded by the emergency grant', () => {
    const { w, u } = armed();
    const r = w.roles;
    r.unresolvedTicks[u] = TRIGGER;
    r.encState[u] = ENC_ACTIVE;
    r.normalDue[u] = 1;
    r.normalDueCount = 1;
    const normal = r.passGrants;
    updateEmergency(w);
    expect(r.passKind[u]).toBe(PASS_EMERGENCY);
    expect(r.normalSuperseded).toBe(1);
    expect(r.passGrants).toBe(normal);
    expect(r.normalDue[u]).toBe(0);
    expect(r.normalDueCount).toBe(0);
  });

  it('a normal window alone keeps its exact timing and does not use the emergency budget', () => {
    const { w, u } = armed();
    const r = w.roles;
    r.unresolvedTicks[u] = 0;
    r.encState[u] = ENC_NONE;
    r.normalDue[u] = 1;
    r.normalDueCount = 1;
    updateEmergency(w);
    expect(r.passKind[u]).toBe(PASS_NORMAL);
    expect(r.passFrom[u]).toBe(w.tick + 1);
    expect(r.passUntil[u]).toBe(w.tick + 1 + PASS);
    expect(r.emergCount[u]).toBe(0);
  });
});

describe('A.1.2 emergency passage: fairness, replay and restart', () => {
  // The default ring (90/210/330 degrees) is itself symmetric about the
  // x-axis, so its enclosed Racer sits on an exact tie that the deterministic
  // resolver breaks in one world direction (measured in A.1.1 too). The
  // mirror test therefore uses a ring rotated off every symmetry axis.
  it('mirrored teams give the mirrored result step for step (asymmetric ring)', () => {
    const blue = ring(12, false, TEAM_BLUE, 0.3);
    const red = ring(12, false, TEAM_RED, 0.3);
    const tb = trace(blue, 80);
    const tr = trace(red, 80);
    expect(tr.k).toEqual(tb.k);
    expect(tr.enc).toEqual(tb.enc);
    expect(tr.soft).toEqual(tb.soft);
    expect(blue.w.roles.emergencyGrants).toBeGreaterThan(0);
    expect(4000 - red.w.posX[red.u]).toBeCloseTo(blue.w.posX[blue.u], 3);
    expect(red.w.posY[red.u]).toBeCloseTo(blue.w.posY[blue.u], 3);
  });

  it('the same commands replay to identical role and order hashes', () => {
    const a = ring(12, true);
    const b = ring(12, true);
    trace(a, 90);
    trace(b, 90);
    expect(hashRoles(b.w)).toBe(hashRoles(a.w));
    expect(hashOrders(b.w)).toBe(hashOrders(a.w));
    expect(a.w.roles.emergencyGrants).toBeGreaterThan(0);
  });

  it('a restart clears every episode, pass kind and counter', () => {
    const f = ring();
    while (f.w.roles.emergCount[f.u] === 0 && f.w.tick < 200) step(f.w);
    expect(f.w.roles.encActive).toBe(1);
    resetMatch(f.w, 20261221);
    const r = f.w.roles;
    expect(r.encActive).toBe(0);
    expect(r.emergencyGrants + r.emergencyDenied + r.encEscapes + r.normalSuperseded).toBe(0);
    expect(r.encState.every((v) => v === 0)).toBe(true);
    expect(r.emergCount.every((v) => v === 0)).toBe(true);
    expect(r.passKind.every((v) => v === 0)).toBe(true);
  });
});

describe('A.1.2 R1: rollback is resolved against the final bodies of the step', () => {
  it(
    'Battle seed 1: Racer 155 / body 295 after step 204 (Codex: 1.025 wu unflagged) is within slack or flagged',
    { timeout: 120_000 },
    () => {
      let checked = false;
      runEnclosureTrial('battle', 1, (w) => {
        if (w.tick !== 205) return;
        checked = true;
        const r = w.roles;
        const o =
          r.radius[155] +
          r.radius[295] -
          Math.hypot(w.posX[155] - w.posX[295], w.posY[155] - w.posY[295]);
        const flagged = r.unresolvedTicks[155] > 0 || !obstructsAt(w, 295, 155, 204);
        if (r.body[155] === 0 && r.body[295] === 1 && !flagged) {
          expect(o).toBeLessThanOrEqual(SLACK + 2e-4);
        }
      });
      expect(checked).toBe(true);
    },
  );
});
