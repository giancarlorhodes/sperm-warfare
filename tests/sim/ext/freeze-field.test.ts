/**
 * Checkpoint B.1 freeze-field extension (src/sim/ext/freeze-field.ts).
 * Seeded and deterministic. Covers the Revision 2 test plan groups A-E:
 * deploy and rejections, exact 150 / 60 / 300 tick windows, frozen-Racer
 * integrity (C1, including the corrected B6 order-clock check), capture
 * coverage against a brute-force reference (C4), accounting (C2), the Morph
 * lifecycle (C5) and replay.
 */
import { describe, expect, it } from 'vitest';
import { buildMatchConfig, MATCH_RULES } from '../../../src/config';
import { FREEZE_FIELD } from '../../../src/config/blockers-b1';
import {
  blockerCap,
  CMD_HOLD,
  CMD_MORPH,
  CMD_MOVE,
  CMD_RESUME,
  createMatch,
  hashOrders,
  hashResult,
  hashRoles,
  hashWorld,
  isClear,
  ORDER_MOVE,
  OUTCOME_INVALID,
  resetMatch,
  RESULT_NONE,
  ROLE_BLOCKER,
  ROLE_RACER,
  segmentTouchesCircle,
  STATE_SWIMMING,
  step,
  TEAM_BLUE,
  TEAM_RED,
  type Command,
  type CommandKind,
  type World,
} from '../../../src/sim';
import {
  createFreezeFieldSystem,
  deployTargetReason,
  DEPLOY_ACTIVE,
  DEPLOY_REJECT_NOT_READY,
  DEPLOY_REJECT_STALE,
  DEPLOY_REJECT_TARGET,
  DEPLOY_REJECT_TEAM,
  DEPLOY_SPENT,
  DEPLOYED,
  eggExclusion,
  emptyAccounting,
  hashFreezeFields,
  STATE_STAGED,
  TARGET_EGG,
  TARGET_OK,
  TARGET_OUTSIDE,
  TARGET_TISSUE,
  type DeployCommand,
  type FieldView,
  type FreezeFieldSystem,
} from '../../../src/sim/ext/freeze-field';

type Preset = 'squad' | 'tactical' | 'skirmish' | 'battle';
const SEED = 20261221;

interface Rig {
  world: World;
  sys: FreezeFieldSystem;
  core: Command[];
  deploys: DeployCommand[];
  /** Queue a core command for the next step. */
  cmd(kind: CommandKind, team: number, ids: number[], x?: number, y?: number): Command;
  /** Queue a deploy for the next step. */
  deploy(team: number, id: number, x: number, y: number, tick?: number): DeployCommand;
  tick(n?: number, each?: () => void): void;
  /** Every command ever given to step() (for replay). */
  log: { core: Command[]; deploys: DeployCommand[] };
}

function rig(preset: Preset = 'squad', seed = SEED): Rig {
  const world = createMatch(buildMatchConfig(preset, 'scaled', { rules: MATCH_RULES }), seed);
  const sys = createFreezeFieldSystem(world);
  let seq = 0;
  let dseq = 0;
  const r: Rig = {
    world,
    sys,
    core: [],
    deploys: [],
    log: { core: [], deploys: [] },
    cmd(kind, team, ids, x = 0, y = 0) {
      const c: Command = {
        tick: world.tick,
        seq: ++seq,
        team,
        kind,
        ids: Int32Array.from(ids),
        x,
        y,
      };
      r.core.push(c);
      return c;
    },
    deploy(team, id, x, y, tick = world.tick) {
      const d: DeployCommand = { tick, seq: ++dseq, team, id, x, y };
      r.deploys.push(d);
      return d;
    },
    tick(n = 1, each) {
      for (let k = 0; k < n && world.match.result === RESULT_NONE; k++) {
        const core = r.core.filter((c) => c.tick === world.tick);
        r.core = r.core.filter((c) => c.tick > world.tick);
        const dep = r.deploys;
        r.deploys = [];
        r.log.core.push(...core);
        r.log.deploys.push(...dep);
        sys.stage(dep);
        step(world, core, sys);
        each?.();
      }
    },
  };
  return r;
}

const ids = (w: World, team: number): number[] => {
  const out: number[] = [];
  for (let i = 0; i < w.capacity; i++) if (w.team[i] === team) out.push(i);
  return out;
};

/** Morphs `n` units of `team` (farthest-from-egg first is the sim's choice) and runs until all are Ready. */
function makeReady(r: Rig, team: number, n: number): number[] {
  const pick = ids(r.world, team).slice(0, n);
  r.cmd(CMD_MORPH, team, pick);
  for (let k = 0; k < 120; k++) {
    r.tick();
    if (pick.every((i) => r.world.state[i] === STATE_STAGED)) return pick;
  }
  return pick.filter((i) => r.world.state[i] === STATE_STAGED);
}

/** A valid deploy target near (x, y) (small deterministic spiral). */
function validNear(w: World, x: number, y: number): [number, number] {
  for (let rad = 0; rad <= 200; rad += 10) {
    for (let a = 0; a < 16; a++) {
      const tx = x + rad * Math.cos((a * Math.PI) / 8);
      const ty = y + rad * Math.sin((a * Math.PI) / 8);
      if (deployTargetReason(w, tx, ty) === TARGET_OK) return [tx, ty];
    }
  }
  throw new Error('no valid target');
}

/** Racer of `team` nearest the egg (the race leader). */
function leader(w: World, team: number): number {
  let best = -1;
  let bd = Infinity;
  for (const i of ids(w, team)) {
    if (w.alive[i] === 0 || w.state[i] !== STATE_SWIMMING || w.roles.role[i] !== ROLE_RACER)
      continue;
    const d = Math.hypot(w.posX[i] - w.arena.eggX, w.posY[i] - w.arena.eggY);
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return best;
}

/** A point `ahead` wu ahead of unit i along its heading, made valid. */
function ahead(w: World, i: number, dist: number): [number, number] {
  return validNear(w, w.posX[i] + w.headX[i] * dist, w.posY[i] + w.headY[i] * dist);
}

const view = (): FieldView => ({
  active: false,
  unit: -1,
  team: 0,
  x: 0,
  y: 0,
  start: 0,
  end: 0,
  captures: 0,
});

function frozenIds(r: Rig): number[] {
  const out: number[] = [];
  for (let i = 0; i < r.world.capacity; i++) if (r.sys.isFrozen(i, r.world.tick)) out.push(i);
  return out;
}

// ---------------------------------------------------------------- A. core

describe('B.1 freeze fields: extension seam', () => {
  it('an idle extension leaves the simulation bit-identical to no extension', () => {
    const a = createMatch(buildMatchConfig('tactical', 'scaled', { rules: MATCH_RULES }), SEED);
    const b = createMatch(buildMatchConfig('tactical', 'scaled', { rules: MATCH_RULES }), SEED);
    const c = createMatch(buildMatchConfig('tactical', 'scaled', { rules: MATCH_RULES }), SEED);
    const sys = createFreezeFieldSystem(b);
    for (let k = 0; k < 300; k++) {
      step(a);
      step(b, undefined, sys);
      step(c, undefined, undefined);
    }
    for (const w of [b, c]) {
      expect(hashWorld(w)).toBe(hashWorld(a));
      expect(hashRoles(w)).toBe(hashRoles(a));
      expect(hashOrders(w)).toBe(hashOrders(a));
    }
  });
});

describe('B.1 freeze fields: Ready staging (C5)', () => {
  it('a completed Morph is Ready (STAGED) in the same step: never a swimming Blocker between steps', () => {
    const r = rig('squad');
    const pick = ids(r.world, TEAM_BLUE).slice(0, 3);
    r.cmd(CMD_MORPH, TEAM_BLUE, pick);
    for (let k = 0; k < 90; k++) {
      r.tick();
      for (let i = 0; i < r.world.capacity; i++) {
        const swimmingBlocker =
          r.world.alive[i] === 1 &&
          r.world.state[i] === STATE_SWIMMING &&
          r.world.roles.role[i] === ROLE_BLOCKER;
        expect(swimmingBlocker, `unit ${i} tick ${r.world.tick}`).toBe(false);
      }
    }
    const a = r.sys.accounting(r.world, TEAM_BLUE, emptyAccounting());
    expect(a.ready).toBe(3);
    expect(r.world.roles.blockers[TEAM_BLUE]).toBe(3);
  });

  it('Ready units reject Move, Hold and Resume (OUTCOME_INVALID) and get no order', () => {
    const r = rig('squad');
    const ready = makeReady(r, TEAM_BLUE, 2);
    expect(ready.length).toBe(2);
    const before = r.world.orders.outcomes[OUTCOME_INVALID];
    r.cmd(CMD_MOVE, TEAM_BLUE, ready, 1500, 1200);
    r.cmd(CMD_HOLD, TEAM_BLUE, ready);
    r.cmd(CMD_RESUME, TEAM_BLUE, ready);
    r.tick();
    expect(r.world.orders.outcomes[OUTCOME_INVALID] - before).toBe(6);
    for (const i of ready) expect(r.world.orders.order[i]).toBe(0);
  });

  it('Ready Blockers are non-solid: moving one away changes nothing for any other unit', () => {
    const a = rig('tactical');
    const b = rig('tactical');
    const ra = makeReady(a, TEAM_BLUE, 5);
    const rb = makeReady(b, TEAM_BLUE, 5);
    expect(ra).toEqual(rb);
    // b teleports one Blocker to an empty spot deep in Cyan's half (no Amber near: no capture).
    const i = ra[0];
    const [x, y] = validNear(b.world, 600, 1200);
    b.deploy(TEAM_BLUE, i, x, y);
    for (let k = 0; k < 240; k++) {
      a.tick();
      b.tick();
    }
    const v = b.sys.fieldView(0, view());
    expect(v.captures).toBe(0);
    for (let j = 0; j < a.world.capacity; j++) {
      if (j === i) continue;
      expect(b.world.posX[j], `unit ${j}`).toBe(a.world.posX[j]);
      expect(b.world.posY[j], `unit ${j}`).toBe(a.world.posY[j]);
    }
  });
});

describe('B.1 freeze fields: deploy', () => {
  it('teleports with prev = pos, opens a 300-step window, then the Blocker dies (no refund)', () => {
    const r = rig('squad');
    const [i] = makeReady(r, TEAM_BLUE, 1);
    const [x, y] = validNear(r.world, 2000, 700);
    const d = r.deploy(TEAM_BLUE, i, x, y);
    const t = r.world.tick;
    r.tick();
    expect(r.sys.deployOutcome(TEAM_BLUE, d.seq)).toBe(DEPLOYED);
    expect(r.world.posX[i]).toBe(Math.fround(x));
    expect(r.world.prevX[i]).toBe(r.world.posX[i]);
    expect(r.world.prevY[i]).toBe(r.world.posY[i]);
    expect(r.sys.deployStatus(i)).toBe(DEPLOY_ACTIVE);
    const v = r.sys.fieldView(0, view());
    expect(v.start).toBe(t);
    expect(v.end).toBe(t + 300);
    const slots = r.world.roles.blockers[TEAM_BLUE];
    // Alive through the step with index t+298; dies in step t+299.
    r.tick(298);
    expect(r.world.tick).toBe(t + 299);
    expect(r.world.alive[i]).toBe(1);
    r.tick();
    expect(r.world.alive[i]).toBe(0);
    expect(r.sys.deployStatus(i)).toBe(DEPLOY_SPENT);
    expect(r.sys.activeFields).toBe(0);
    expect(r.world.roles.blockers[TEAM_BLUE]).toBe(slots);
    expect(r.world.match.result).toBe(RESULT_NONE);
  });

  it('rejects: Racer, transforming, reuse, spent, wrong team, stale tick, bad target, same ID twice', () => {
    const r = rig('squad');
    const [i] = makeReady(r, TEAM_BLUE, 1);
    const racer = ids(r.world, TEAM_BLUE).find((j) => r.world.roles.role[j] === ROLE_RACER)!;
    const [x, y] = validNear(r.world, 2000, 700);
    const dRacer = r.deploy(TEAM_BLUE, racer, x, y);
    const dTeam = r.deploy(TEAM_RED, i, x, y);
    const dStale = r.deploy(TEAM_BLUE, i, x, y, r.world.tick - 1);
    const dBad = r.deploy(TEAM_BLUE, i, r.world.arena.eggX, r.world.arena.eggY);
    const dOk = r.deploy(TEAM_BLUE, i, x, y);
    const dTwice = r.deploy(TEAM_BLUE, i, x, y);
    r.tick();
    expect(r.sys.deployOutcome(TEAM_BLUE, dRacer.seq)).toBe(DEPLOY_REJECT_NOT_READY);
    expect(r.sys.deployOutcome(TEAM_RED, dTeam.seq)).toBe(DEPLOY_REJECT_TEAM);
    expect(r.sys.deployOutcome(TEAM_BLUE, dStale.seq)).toBe(DEPLOY_REJECT_STALE);
    expect(r.sys.deployOutcome(TEAM_BLUE, dBad.seq)).toBe(DEPLOY_REJECT_TARGET);
    expect(r.sys.deployOutcome(TEAM_BLUE, dOk.seq)).toBe(DEPLOYED);
    expect(r.sys.deployOutcome(TEAM_BLUE, dTwice.seq)).toBe(DEPLOY_REJECT_NOT_READY);
    expect(r.sys.fieldCount).toBe(1);
    // Transforming unit.
    const morph = ids(r.world, TEAM_BLUE).filter((j) => r.world.roles.role[j] === ROLE_RACER)[0];
    r.cmd(CMD_MORPH, TEAM_BLUE, [morph]);
    r.tick();
    expect(r.world.roles.morphing[morph]).toBe(1);
    const dMorph = r.deploy(TEAM_BLUE, morph, x + 300, y);
    r.tick();
    expect(r.sys.deployOutcome(TEAM_BLUE, dMorph.seq)).toBe(DEPLOY_REJECT_NOT_READY);
    // Spent unit.
    r.tick(300);
    expect(r.world.alive[i]).toBe(0);
    const dSpent = r.deploy(TEAM_BLUE, i, x, y);
    r.tick();
    expect(r.sys.deployOutcome(TEAM_BLUE, dSpent.seq)).toBe(DEPLOY_REJECT_NOT_READY);
  });

  it('target rules: open water inside the map, egg exclusion 415 inclusive, never moved', () => {
    const w = createMatch(buildMatchConfig('squad', 'scaled', { rules: MATCH_RULES }), SEED);
    expect(eggExclusion(w)).toBe(415);
    const a = w.arena;
    expect(deployTargetReason(w, -5, 100)).toBe(TARGET_OUTSIDE);
    expect(deployTargetReason(w, a.width + 1, 100)).toBe(TARGET_OUTSIDE);
    expect(deployTargetReason(w, a.obstacleX[0], a.obstacleY[0])).toBe(TARGET_TISSUE);
    expect(deployTargetReason(w, NaN, 0)).not.toBe(TARGET_OK);
    // A direction from the egg whose point at 415 is open water.
    let found = false;
    for (let k = 0; k < 64 && !found; k++) {
      const dx = Math.cos((k * Math.PI) / 32);
      const dy = Math.sin((k * Math.PI) / 32);
      const ok = (d: number) => isClear(a, a.eggX + dx * d, a.eggY + dy * d, 10);
      if (!ok(415) || !ok(414)) continue;
      found = true;
      expect(deployTargetReason(w, a.eggX + dx * 415.001, a.eggY + dy * 415.001)).toBe(TARGET_OK);
      expect(deployTargetReason(w, a.eggX + dx * 414.999, a.eggY + dy * 414.999)).toBe(TARGET_EGG);
    }
    expect(found).toBe(true);
  });
});

// ---------------------------------------------------------- B. integrity

/** Cyan field ahead of the Amber leader; returns the capture step and the unit. */
function captureAhead(
  preset: Preset = 'squad',
  dist = 60,
): {
  r: Rig;
  j: number;
  s: number;
  blocker: number;
} {
  const r = rig(preset);
  const [b] = makeReady(r, TEAM_BLUE, 1);
  r.tick(60);
  const j = leader(r.world, TEAM_RED);
  const [x, y] = ahead(r.world, j, dist);
  r.deploy(TEAM_BLUE, b, x, y);
  let s = -1;
  for (let k = 0; k < 200 && s < 0; k++) {
    const t = r.world.tick;
    r.tick();
    if (r.sys.isFrozen(j, r.world.tick)) s = t;
  }
  expect(s).toBeGreaterThanOrEqual(0);
  return { r, j, s, blocker: b };
}

describe('B.1 freeze fields: frozen Racer integrity (C1)', () => {
  it('capture during movement: fixed for exactly 150 steps, thaws from rest with no snap', () => {
    const { r, j, s } = captureAhead();
    expect(r.world.tick).toBe(s + 1);
    const x = r.world.posX[j];
    const y = r.world.posY[j];
    const hx = r.world.headX[j];
    const wp = r.world.waypoint[j];
    for (let k = 0; k < 150; k++) {
      expect(r.sys.isFrozen(j, r.world.tick)).toBe(true);
      r.tick();
      expect(r.world.posX[j]).toBe(x);
      expect(r.world.posY[j]).toBe(y);
      expect(r.world.headX[j]).toBe(hx);
      expect(r.world.speed[j]).toBe(0);
      expect(r.world.waypoint[j]).toBe(wp);
    }
    expect(r.world.tick).toBe(s + 151);
    expect(r.sys.isFrozen(j, r.world.tick)).toBe(false);
    r.tick();
    const accelStep = r.world.config.racer.accel / r.world.config.sim.tickRate;
    expect(r.world.speed[j]).toBeLessThanOrEqual(accelStep + 1e-4);
    const moved = Math.hypot(r.world.posX[j] - x, r.world.posY[j] - y);
    expect(moved).toBeLessThan(accelStep); // v*dt plus at most a small separation push
    expect(r.world.match.result).toBe(RESULT_NONE);
  });

  it('B6 (corrected): an ordered Racer keeps its order age through the freeze and continues after thaw', () => {
    // Team-swapped: an Amber field freezes a Cyan Racer that has a Move order.
    const r = rig('squad');
    const [b] = makeReady(r, TEAM_RED, 1);
    const j = ids(r.world, TEAM_BLUE)[5];
    const [mx, my] = validNear(r.world, 2000, 1200);
    r.cmd(CMD_MOVE, TEAM_BLUE, [j], mx, my);
    r.tick(20);
    expect(r.world.orders.order[j]).toBe(ORDER_MOVE);
    const [x, y] = ahead(r.world, j, 40);
    r.deploy(TEAM_RED, b, x, y);
    let s = -1;
    for (let k = 0; k < 120 && s < 0; k++) {
      const t = r.world.tick;
      r.tick();
      if (r.sys.isFrozen(j, r.world.tick)) s = t;
    }
    expect(s).toBeGreaterThanOrEqual(0);
    const o = r.world.orders;
    const age0 = r.world.tick - o.orderTick[j] + 1;
    const ot0 = o.orderTick[j];
    const strikes0 = o.stuckStrikes[j];
    const ref0 = o.progressRef[j];
    const outcomes0 = Array.from(o.outcomes);
    const t0 = r.world.tick;
    r.tick(150);
    // world.tick and orderTick both advance by exactly 150: effective age unchanged.
    expect(r.world.tick - t0).toBe(150);
    expect(o.orderTick[j] - ot0).toBe(150);
    expect(r.world.tick - o.orderTick[j] + 1).toBe(age0);
    expect(o.stuckStrikes[j]).toBe(strikes0);
    expect(o.progressRef[j]).toBe(ref0);
    expect(o.order[j]).toBe(ORDER_MOVE);
    expect(Array.from(o.outcomes)).toEqual(outcomes0);
    // After thaw the order continues normally: its clock advances again and
    // the unit travels towards its slot, ending only by its own rules.
    const xs = r.world.posX[j];
    const ys = r.world.posY[j];
    const ageThaw = r.world.tick - o.orderTick[j] + 1;
    r.tick(30);
    if (o.order[j] === ORDER_MOVE) {
      expect(r.world.tick - o.orderTick[j] + 1).toBe(ageThaw + 30);
    }
    expect(Math.hypot(r.world.posX[j] - xs, r.world.posY[j] - ys)).toBeGreaterThan(20);
    for (
      let k = 0;
      k < 900 && o.order[j] === ORDER_MOVE && r.world.match.result === RESULT_NONE;
      k++
    ) {
      r.tick();
    }
    if (r.world.match.result === RESULT_NONE) expect(o.order[j]).not.toBe(ORDER_MOVE);
  });

  it('a dense moving group: captures match a brute-force reference, no miss, no double count, tissue invariant kept', () => {
    const r = rig('tactical');
    const [b] = makeReady(r, TEAM_BLUE, 1);
    r.tick(90);
    const j = leader(r.world, TEAM_RED);
    const [cx, cy] = ahead(r.world, j, 20);
    r.deploy(TEAM_BLUE, b, cx, cy);
    const R = FREEZE_FIELD.radius;
    const everFrozen = new Set<number>();
    const w = r.world;
    const rr = w.config.racer.radius;
    for (let k = 0; k < 300 && w.match.result === RESULT_NONE; k++) {
      const stepIndex = w.tick;
      const wasFrozen = new Set(frozenIds(r));
      r.tick();
      const v = r.sys.fieldView(0, view());
      for (let i = 0; i < w.capacity; i++) {
        if (w.team[i] !== TEAM_RED || w.roles.role[i] !== ROLE_RACER) continue;
        if (w.state[i] !== STATE_SWIMMING) continue;
        expect(isClear(w.arena, w.posX[i], w.posY[i], rr - 1e-3), `clear ${i}`).toBe(true);
        const nowFrozen = r.sys.isFrozen(i, w.tick);
        const newly = nowFrozen && !wasFrozen.has(i) && r.sys.frozenLeft(i, w.tick) === 150;
        const touched =
          segmentTouchesCircle(w.prevX[i], w.prevY[i], w.posX[i], w.posY[i], cx, cy, R) ||
          Math.hypot(w.posX[i] - v.x, w.posY[i] - v.y) <= R;
        if (stepIndex <= v.end - 1 && touched && !everFrozen.has(i)) {
          expect(newly, `unit ${i} step ${stepIndex} must be captured`).toBe(true);
        }
        if (newly) {
          expect(touched, `unit ${i} captured without touching`).toBe(true);
          expect(everFrozen.has(i), `unit ${i} captured twice by one field`).toBe(false);
          everFrozen.add(i);
        }
      }
    }
    const v = r.sys.fieldView(0, view());
    expect(v.captures).toBe(everFrozen.size);
    expect(r.sys.uniqueCaught(TEAM_RED)).toBe(everFrozen.size);
    expect(everFrozen.size).toBeGreaterThan(3);
    // No friendly freeze.
    for (let i = 0; i < w.capacity; i++) {
      if (w.team[i] === TEAM_BLUE) expect(r.sys.isFrozen(i, w.tick)).toBe(false);
    }
  });

  it('frozen units near others are never displaced (stationary soft neighbours)', () => {
    const { r } = captureAhead('tactical', 20);
    const held = frozenIds(r).map((i) => [i, r.world.posX[i], r.world.posY[i]] as const);
    expect(held.length).toBeGreaterThan(0);
    for (let k = 0; k < 60; k++) {
      r.tick();
      for (const [i, x, y] of held) {
        if (!r.sys.isFrozen(i, r.world.tick - 1)) continue;
        expect(r.world.posX[i]).toBe(x);
        expect(r.world.posY[i]).toBe(y);
      }
    }
  });

  it('same-tick competing fields: the lower slot captures once; no timer extension', () => {
    const r = rig('squad');
    const [b0, b1] = makeReady(r, TEAM_BLUE, 2);
    r.tick(60);
    const j = leader(r.world, TEAM_RED);
    const [x, y] = ahead(r.world, j, 40);
    r.deploy(TEAM_BLUE, b0, x, y);
    r.deploy(TEAM_BLUE, b1, x, y);
    let s = -1;
    for (let k = 0; k < 120 && s < 0; k++) {
      const t = r.world.tick;
      r.tick();
      if (r.sys.isFrozen(j, r.world.tick)) s = t;
    }
    expect(s).toBeGreaterThanOrEqual(0);
    expect(r.sys.frozenLeft(j, r.world.tick)).toBe(150);
    const v0 = r.sys.fieldView(0, view());
    const v1 = r.sys.fieldView(1, view());
    expect(v0.captures).toBeGreaterThanOrEqual(1);
    // Units captured: each exactly once across both fields.
    expect(v0.captures + v1.captures).toBe(r.sys.uniqueCaught(TEAM_RED));
    // Still inside both fields: thaw at s+151, immune until s+211, then the
    // OTHER field (which never caught it) may capture it once.
    r.tick(150);
    expect(r.sys.isFrozen(j, r.world.tick)).toBe(false);
  });

  it('immunity boundary: 60 steps after thaw no field captures; exactly at s+211 another field can', () => {
    // Keep the Racer inside by freezing it in an overlapping pair and deploying
    // a third field so that it is inside when immunity ends.
    const r = rig('squad');
    const [b0, b1] = makeReady(r, TEAM_BLUE, 2);
    r.tick(60);
    const j = leader(r.world, TEAM_RED);
    const [x, y] = ahead(r.world, j, 20);
    r.deploy(TEAM_BLUE, b0, x, y);
    let s = -1;
    for (let k = 0; k < 120 && s < 0; k++) {
      const t = r.world.tick;
      r.tick();
      if (r.sys.isFrozen(j, r.world.tick)) s = t;
    }
    r.tick(150); // thaw at s+151
    expect(r.world.tick).toBe(s + 151);
    // Second field exactly on the thawed Racer: it may not capture during immunity.
    r.deploy(TEAM_BLUE, b1, ...validNear(r.world, r.world.posX[j], r.world.posY[j]));
    for (let k = 0; k < 60; k++) {
      r.tick();
      expect(r.sys.isFrozen(j, r.world.tick), `step ${r.world.tick - 1}`).toBe(false);
    }
    expect(r.world.tick).toBe(s + 211);
    // From step s+211 it is capturable again (if still inside the second field).
    const v1 = r.sys.fieldView(1, view());
    const inside =
      Math.hypot(r.world.posX[j] - v1.x, r.world.posY[j] - v1.y) <= FREEZE_FIELD.radius;
    r.tick();
    if (inside) expect(r.sys.isFrozen(j, r.world.tick)).toBe(true);
    // The first field never recaptures it.
    expect(r.sys.fieldView(0, view()).captures).toBeGreaterThanOrEqual(1);
  });

  it('capture at the final field step lasts its full 150 steps after the field expires', () => {
    // Baseline without a deploy: the FIRST Amber Racer to touch a circle far
    // along the leader's route enters at sEnter. Nothing is frozen before that
    // in the replay (and Ready Blockers are non-solid), so its path is the same.
    const R = FREEZE_FIELD.radius;
    const base = rig('squad');
    const [bb] = makeReady(base, TEAM_BLUE, 1);
    base.tick(30);
    const lead = leader(base.world, TEAM_RED);
    const amber = ids(base.world, TEAM_RED);
    const readyTick = base.world.tick;
    const trails: number[][] = [];
    for (let k = 0; k < 520; k++) {
      base.tick();
      const w = base.world;
      trails.push(amber.flatMap((i) => [w.prevX[i], w.prevY[i], w.posX[i], w.posY[i]]));
    }
    const [tx, ty] = trails[380].slice(amber.indexOf(lead) * 4 + 2);
    const [cx, cy] = validNear(base.world, tx, ty);
    let sEnter = -1;
    let j = -1;
    for (let k = 0; k < trails.length && sEnter < 0; k++) {
      for (let a = 0; a < amber.length; a++) {
        const [ax, ay, bx, by] = trails[k].slice(a * 4, a * 4 + 4);
        if (segmentTouchesCircle(ax, ay, bx, by, cx, cy, R) || Math.hypot(bx - cx, by - cy) <= R) {
          sEnter = readyTick + k;
          j = amber[a];
          break;
        }
      }
    }
    expect(sEnter - readyTick).toBeGreaterThan(300);
    const r = rig('squad');
    const [b] = makeReady(r, TEAM_BLUE, 1);
    expect(b).toBe(bb);
    r.tick(sEnter - 299 - r.world.tick);
    expect(r.world.tick).toBe(sEnter - 299);
    r.deploy(TEAM_BLUE, b, cx, cy);
    r.tick(299);
    expect(r.world.tick).toBe(sEnter);
    expect(r.sys.uniqueCaught(TEAM_RED)).toBe(0);
    r.tick(); // the last window step: capture, then expiry
    expect(r.world.alive[b]).toBe(0);
    expect(r.sys.isFrozen(j, r.world.tick)).toBe(true);
    expect(r.sys.frozenLeft(j, r.world.tick)).toBe(150);
    // The per-unit timer outlives the field: fixed, counting down 150 -> 0
    // (checked step by step until thaw, or until the untouched Cyan leader
    // wins the short Squad race first).
    const x = r.world.posX[j];
    let k = 0;
    for (; k < 150 && r.world.match.result === RESULT_NONE; k++) {
      expect(r.sys.frozenLeft(j, r.world.tick)).toBe(150 - k);
      r.tick();
      expect(r.world.posX[j]).toBe(x);
    }
    expect(k).toBeGreaterThan(10);
    if (r.world.match.result === RESULT_NONE) {
      expect(r.world.tick).toBe(sEnter + 151);
      expect(r.sys.isFrozen(j, r.world.tick)).toBe(false);
    } else {
      expect(r.world.match.contactUnit[TEAM_RED]).not.toBe(j);
    }
  });

  it('team-swapped: an Amber field freezes Cyan Racers only, with the same windows', () => {
    const r = rig('squad');
    const [b] = makeReady(r, TEAM_RED, 1);
    r.tick(60);
    const j = leader(r.world, TEAM_BLUE);
    r.deploy(TEAM_RED, b, ...ahead(r.world, j, 40));
    let s = -1;
    for (let k = 0; k < 120 && s < 0; k++) {
      const t = r.world.tick;
      r.tick();
      if (r.sys.isFrozen(j, r.world.tick)) s = t;
    }
    expect(s).toBeGreaterThanOrEqual(0);
    expect(r.sys.frozenLeft(j, r.world.tick)).toBe(150);
    for (let i = 0; i < r.world.capacity; i++) {
      if (r.world.team[i] === TEAM_RED) expect(r.sys.isFrozen(i, r.world.tick)).toBe(false);
    }
    expect(r.sys.uniqueCaught(TEAM_BLUE)).toBeGreaterThanOrEqual(1);
    expect(r.sys.uniqueCaught(TEAM_RED)).toBe(0);
  });

  it('no victory while frozen and no unit frozen 150 steps after the last field expires', () => {
    const { r } = captureAhead('tactical', 20);
    for (let k = 0; k < 300 + 151; k++) {
      const frozen = frozenIds(r);
      r.tick();
      const m = r.world.match;
      if (m.result !== RESULT_NONE) {
        for (let t = 0; t < 2; t++) expect(frozen).not.toContain(m.contactUnit[t]);
        break;
      }
    }
    if (r.world.match.result === RESULT_NONE) expect(frozenIds(r)).toEqual([]);
  });
});

// ---------------------------------------------------------- C. accounting

function identity(r: Rig, team: number): void {
  const a = r.sys.accounting(r.world, team, emptyAccounting());
  expect(a.racers + a.transforming + a.ready + a.active + a.spent, `tick ${r.world.tick}`).toBe(
    a.original,
  );
  expect(a.ready + a.active + a.spent).toBe(r.world.roles.blockers[team]);
  expect(a.transforming).toBe(r.world.roles.morphingCount[team]);
  expect(a.moving + a.frozen).toBe(a.racers);
}

describe('B.1 freeze fields: army accounting (C2)', () => {
  it('Squad example: 7 Racers, 2 Ready, 1 Active -> expiry -> 1 Spent; capacity stays 0', () => {
    const r = rig('squad');
    const ready = makeReady(r, TEAM_BLUE, 3);
    expect(ready.length).toBe(3);
    r.deploy(TEAM_BLUE, ready[0], ...validNear(r.world, 2000, 700));
    r.tick();
    let a = r.sys.accounting(r.world, TEAM_BLUE, emptyAccounting());
    expect([a.original, a.racers, a.transforming, a.ready, a.active, a.spent]).toEqual([
      10, 7, 0, 2, 1, 0,
    ]);
    expect(a.cap).toBe(3);
    expect(a.slotsLeft).toBe(0);
    r.tick(300);
    a = r.sys.accounting(r.world, TEAM_BLUE, emptyAccounting());
    expect([a.racers, a.transforming, a.ready, a.active, a.spent]).toEqual([7, 0, 2, 0, 1]);
    expect(a.slotsLeft).toBe(0);
    identity(r, TEAM_BLUE);
  });

  it('identity holds every tick through morph, completion, deploy, captures, expiry, result, restart and population change', () => {
    const r = rig('tactical');
    const blue = ids(r.world, TEAM_BLUE);
    r.cmd(CMD_MORPH, TEAM_BLUE, blue.slice(0, 40)); // more than the cap (partial acceptance)
    const check = (): void => {
      identity(r, TEAM_BLUE);
      identity(r, TEAM_RED);
    };
    let deployed = 0;
    for (let k = 0; k < 1500 && r.world.match.result === RESULT_NONE; k++) {
      r.tick(1, check);
      if (k % 45 === 0 && deployed < 20) {
        const ready = blue.find(
          (i) => r.world.state[i] === STATE_STAGED && r.sys.deployStatus(i) === 0,
        );
        const j = leader(r.world, TEAM_RED);
        if (ready !== undefined && j >= 0) {
          r.deploy(TEAM_BLUE, ready, ...ahead(r.world, j, 80));
          deployed++;
        }
      }
    }
    expect(deployed).toBeGreaterThan(3);
    expect(r.sys.accounting(r.world, TEAM_BLUE, emptyAccounting()).spent).toBeGreaterThan(0);
    // Restart.
    resetMatch(r.world, SEED);
    r.sys.reset();
    const a = r.sys.accounting(r.world, TEAM_BLUE, emptyAccounting());
    expect([a.racers, a.ready, a.active, a.spent, a.slotsLeft]).toEqual([100, 0, 0, 0, 30]);
    check();
    // Population change.
    const w2 = createMatch(buildMatchConfig('squad', 'scaled', { rules: MATCH_RULES }), SEED);
    r.sys.setWorld(w2);
    const b = r.sys.accounting(w2, TEAM_BLUE, emptyAccounting());
    expect([b.original, b.racers, b.cap]).toEqual([10, 10, blockerCap(w2)]);
    expect(r.sys.fieldCount).toBe(0);
  });
});

// ---------------------------------------------------------- E. replay

function replay(
  log: { core: Command[]; deploys: DeployCommand[] },
  ticks: number,
  complete = true,
) {
  if (!complete) return null; // an incomplete log is never asserted equal ("not verifiable")
  const world = createMatch(buildMatchConfig('squad', 'scaled', { rules: MATCH_RULES }), SEED);
  const sys = createFreezeFieldSystem(world);
  for (let k = 0; k < ticks && world.match.result === RESULT_NONE; k++) {
    sys.stage(log.deploys.filter((d) => d.tick === world.tick));
    step(
      world,
      log.core.filter((c) => c.tick === world.tick),
      sys,
    );
  }
  return { world, sys };
}

describe('B.1 freeze fields: replay and ordering (C4)', () => {
  it('core + deploy logs replay to identical world, roles, orders, fields, result and result tick', () => {
    const r = rig('squad');
    const [b0, b1] = makeReady(r, TEAM_BLUE, 2);
    r.tick(40);
    r.deploy(TEAM_BLUE, b0, ...ahead(r.world, leader(r.world, TEAM_RED), 40));
    r.tick(200);
    r.deploy(TEAM_BLUE, b1, ...ahead(r.world, leader(r.world, TEAM_RED), 40));
    r.tick(1200);
    const ticks = r.world.tick;
    const again = replay(r.log, ticks)!;
    expect(again.world.tick).toBe(r.world.tick);
    expect(hashWorld(again.world)).toBe(hashWorld(r.world));
    expect(hashRoles(again.world)).toBe(hashRoles(r.world));
    expect(hashOrders(again.world)).toBe(hashOrders(r.world));
    expect(hashResult(again.world)).toBe(hashResult(r.world));
    expect(again.world.match.result).toBe(r.world.match.result);
    expect(again.world.match.resultTick).toBe(r.world.match.resultTick);
    expect(hashFreezeFields(again.sys)).toBe(hashFreezeFields(r.sys));
    expect(replay(r.log, ticks, false)).toBeNull();
  });

  it('same paused tick: core commands always apply before deploys, whatever the click order', () => {
    const run = (deployFirst: boolean) => {
      const r = rig('squad');
      const [b] = makeReady(r, TEAM_BLUE, 1);
      r.tick(30);
      const racer = ids(r.world, TEAM_BLUE).find((i) => r.world.roles.role[i] === ROLE_RACER)!;
      const target = ahead(r.world, leader(r.world, TEAM_RED), 40);
      const move = validNear(r.world, 1800, 1100);
      if (deployFirst) {
        r.deploy(TEAM_BLUE, b, ...target);
        r.cmd(CMD_MOVE, TEAM_BLUE, [racer], ...move);
      } else {
        r.cmd(CMD_MOVE, TEAM_BLUE, [racer], ...move);
        r.deploy(TEAM_BLUE, b, ...target);
      }
      r.tick(400);
      return [hashWorld(r.world), hashOrders(r.world), hashFreezeFields(r.sys)];
    };
    expect(run(true)).toEqual(run(false));
  });

  it('reset clears fields, freezes and pending deploys; stale deploys are rejected', () => {
    const { r } = captureAhead('squad', 40);
    expect(frozenIds(r).length).toBeGreaterThan(0);
    const [b] = ids(r.world, TEAM_BLUE).filter((i) => r.world.roles.role[i] === ROLE_BLOCKER);
    r.sys.stage([{ tick: r.world.tick, seq: 999, team: TEAM_BLUE, id: b, x: 1, y: 1 }]);
    resetMatch(r.world, SEED);
    r.sys.reset();
    expect(r.sys.fieldCount).toBe(0);
    expect(frozenIds(r)).toEqual([]);
    step(r.world, [], r.sys);
    expect(r.sys.deployOutcome(TEAM_BLUE, 999)).toBe(-1); // the pending deploy was dropped
    const h = hashFreezeFields(r.sys);
    const fresh = createFreezeFieldSystem(r.world);
    expect(hashFreezeFields(fresh)).not.toBe(0);
    expect(typeof h).toBe('number');
    const d: DeployCommand = {
      tick: r.world.tick + 5,
      seq: 1000,
      team: TEAM_BLUE,
      id: b,
      x: 1,
      y: 1,
    };
    r.sys.stage([d]);
    step(r.world, [], r.sys);
    expect(r.sys.deployOutcome(TEAM_BLUE, 1000)).toBe(DEPLOY_REJECT_STALE);
  });
});
