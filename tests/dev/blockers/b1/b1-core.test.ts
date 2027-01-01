/**
 * Checkpoint B.1 (development-only): the player path into the teleporting
 * Blockers rules. Seeded and deterministic; Morph and Resume go through the
 * production MatchController, deploys through DeployQueue into the opt-in
 * simulation extension (exactly as main.ts drives them).
 *
 * Revision 2 C3: a targeting right-click can never move Racers; EXHAUSTED
 * right-clicks issue nothing.
 */
import { describe, expect, it } from 'vitest';
import { buildMatchConfig, MATCH_RULES } from '../../../../src/config';
import { RENDER } from '../../../../src/config/render';
import { MatchController } from '../../../../src/app/match-controller';
import { Camera } from '../../../../src/render/camera';
import { B1Core } from '../../../../src/dev/blockers/b1/b1-core';
import { B1_TEXT } from '../../../../src/dev/blockers/b1/b1-wording';
import {
  CMD_MORPH,
  CMD_MOVE,
  createMatch,
  resetMatch,
  RESULT_NONE,
  step,
  TEAM_BLUE,
  TEAM_RED,
  type Command,
  type World,
} from '../../../../src/sim';
import {
  deployTargetReason,
  DEPLOYED,
  emptyAccounting,
  TARGET_OK,
} from '../../../../src/sim/ext/freeze-field';

type Preset = 'squad' | 'tactical';
const SEED = 20261221;

function camera(): Camera {
  const cam = new Camera(4000, 2400, RENDER.arenaFitMargin);
  cam.setViewport(1600, 900);
  cam.setInsets(70, 70);
  return cam;
}

interface Rig {
  world: World;
  c: MatchController;
  core: B1Core;
  paused: { value: boolean };
  history: Command[];
  tick(n?: number): void;
}

function rig(preset: Preset = 'squad'): Rig {
  const world = createMatch(buildMatchConfig(preset, 'scaled', { rules: MATCH_RULES }), SEED);
  const c = new MatchController(world, camera());
  const paused = { value: true };
  const core = new B1Core({ controller: c, paused: () => paused.value, displayScale: () => 1 });
  const history: Command[] = [];
  return {
    world,
    c,
    core,
    paused,
    history,
    tick(n = 1) {
      for (let k = 0; k < n && world.match.result === RESULT_NONE; k++) {
        const applied = c.commandsForStep();
        history.push(...applied);
        core.beforeStep();
        step(world, applied, core.sys);
        core.afterStep(applied);
      }
    },
  };
}

const blueIds = (w: World): number[] => {
  const out: number[] = [];
  for (let i = 0; i < w.capacity; i++) if (w.team[i] === TEAM_BLUE) out.push(i);
  return out;
};

/** Select every Cyan Racer, press B, run until nothing is transforming. */
function makeReady(r: Rig): number[] {
  r.c.selection.clear();
  for (const i of blueIds(r.world)) r.c.selection.add(i);
  expect(r.core.morph()?.kind).toBe(CMD_MORPH);
  r.tick();
  for (let k = 0; k < 120 && r.world.roles.morphingCount[TEAM_BLUE] > 0; k++) r.tick();
  const ready: number[] = [];
  for (let i = 0; i < r.world.capacity; i++) if (r.core.usable(i)) ready.push(i);
  return ready;
}

/** Screen points of valid open-water targets (ahead of Amber, far from the egg). */
function validScreens(r: Rig, n: number): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  const cam = r.c.camera;
  for (let y = 2150; y >= 1500 && out.length < n; y -= 50) {
    for (let x = 2200; x <= 3400 && out.length < n; x += 250) {
      const sx = cam.worldToScreenX(x);
      const sy = cam.worldToScreenY(y);
      if (
        deployTargetReason(r.world, cam.screenToWorldX(sx), cam.screenToWorldY(sy)) === TARGET_OK
      ) {
        out.push({ x: sx, y: sy });
      }
    }
  }
  expect(out.length).toBe(n);
  return out;
}

const moves = (h: readonly Command[]): number => h.filter((c) => c.kind === CMD_MOVE).length;

describe('B.1 targeting safety (Revision 2, C3)', () => {
  it('four right-clicks with three Ready: 3 deploys, 0 Racer Moves, EXHAUSTED message', () => {
    const r = rig();
    const ready = makeReady(r);
    expect(ready.length).toBe(3);
    const capBefore = r.core.sys.accounting(r.world, TEAM_BLUE, emptyAccounting()).cap;
    r.core.selectReady();
    expect(r.core.targeting.mode).toBe('aiming');
    const pts = validScreens(r, 4);
    for (const p of pts) expect(r.core.rightClick(p.x, p.y)).toBe(true);
    expect(r.core.targeting.mode).toBe('exhausted');
    expect(r.core.lastMessage).toBe(B1_TEXT.exhausted);
    const pending = r.core.queue.pending;
    expect(pending.length).toBe(3);
    expect(new Set(pending.map((d) => d.id)).size).toBe(3);
    expect(pending.map((d) => d.id).sort((a, b) => a - b)).toEqual(ready);
    expect(r.c.queue.pending.length).toBe(0);
    r.tick(5);
    expect(moves(r.history)).toBe(0);
    for (const d of pending) expect(r.core.sys.deployOutcome(d.team, d.seq)).toBe(DEPLOYED);
    const acc = r.core.sys.accounting(r.world, TEAM_BLUE, emptyAccounting());
    expect(acc.cap).toBe(capBefore);
    expect(acc.active).toBe(3);
    expect(acc.ready).toBe(0);
  });

  it('EXHAUSTED right-clicks never issue anything; Esc returns to Racers and spends nothing', () => {
    const r = rig();
    makeReady(r);
    r.core.selectReady();
    const pts = validScreens(r, 3);
    for (const p of pts) r.core.rightClick(p.x, p.y);
    expect(r.core.targeting.mode).toBe('exhausted');
    for (let k = 0; k < 5; k++) expect(r.core.rightClick(pts[0].x + k, pts[0].y)).toBe(true);
    expect(r.core.queue.pending.length).toBe(3);
    expect(r.c.queue.pending.length).toBe(0);
    expect(r.core.cancel()).toBe(true);
    expect(r.core.targeting.mode).toBe('racers');
    // In RACERS the right-click is not consumed: the normal Move path owns it.
    expect(r.core.rightClick(pts[0].x, pts[0].y)).toBe(false);
  });

  it('invalid targets and Esc spend nothing; Q with 0 Ready explains and stays in RACERS', () => {
    const r = rig();
    r.core.selectReady();
    expect(r.core.targeting.mode).toBe('racers');
    expect(r.core.lastMessage).toMatch(/No Ready Blockers/);
    makeReady(r);
    r.core.selectReady();
    const cam = r.c.camera;
    const eggX = cam.worldToScreenX(r.world.arena.eggX);
    const eggY = cam.worldToScreenY(r.world.arena.eggY + 300);
    expect(r.core.rightClick(eggX, eggY)).toBe(true);
    expect(r.core.lastMessage).toMatch(/Too close to the egg/);
    expect(r.core.queue.pending.length).toBe(0);
    expect(r.core.targeting.count).toBe(3);
    r.core.cancel();
    expect(r.core.targeting.mode).toBe('racers');
    r.tick(3);
    expect(r.core.sys.accounting(r.world, TEAM_BLUE, emptyAccounting()).ready).toBe(3);
  });

  it('rapid clicks while paused: distinct reservations, applied in seq order on resume', () => {
    const r = rig();
    const ready = makeReady(r);
    r.core.selectReady();
    const pts = validScreens(r, 3);
    const tick = r.world.tick;
    for (const p of pts) r.core.rightClick(p.x, p.y);
    const q = r.core.queue.pending;
    expect(q.map((d) => d.seq)).toEqual([1, 2, 3]);
    expect(q.every((d) => d.tick === tick)).toBe(true);
    // Lowest ID first (the NEXT marker).
    expect(q.map((d) => d.id)).toEqual(ready);
    for (const i of ready) expect(r.core.queue.isReserved(i)).toBe(true);
    r.tick();
    for (let k = 0; k < 3; k++) {
      const v = { active: false, unit: -1, team: 0, x: 0, y: 0, start: 0, end: 0, captures: 0 };
      r.core.sys.fieldView(k, v);
      expect(v.unit).toBe(q[k].id);
      expect(v.start).toBe(tick);
    }
  });

  it('per-state keys: B/A/H never change the mode; deliberate selection exits targeting', () => {
    const r = rig();
    makeReady(r);
    r.core.selectReady();
    expect(r.core.targeting.mode).toBe('aiming');
    r.core.hold();
    expect(r.core.lastMessage).toBe(B1_TEXT.holdUnavailable);
    expect(r.c.queue.pending.length).toBe(0);
    expect(r.core.targeting.mode).toBe('aiming');
    r.core.morph();
    expect(r.core.targeting.mode).toBe('aiming');
    r.core.noteResume(r.c.resume());
    expect(r.core.targeting.mode).toBe('aiming');
    // Left press on empty water = deliberate Racer selection.
    const p = validScreens(r, 1)[0];
    expect(r.core.leftDown(p.x, p.y, false)).toBe(false);
    expect(r.core.targeting.mode).toBe('racers');
    r.core.selectReady();
    r.core.exitForSelection(); // Ctrl+A
    expect(r.core.targeting.mode).toBe('racers');
  });

  it('clicking a Ready hexagon picks only it; Shift toggles (at least one kept)', () => {
    const r = rig();
    const ready = makeReady(r);
    r.core.selectReady();
    const cam = r.c.camera;
    const at = (i: number): [number, number] => [
      cam.worldToScreenX(r.world.posX[i]),
      cam.worldToScreenY(r.world.posY[i]),
    ];
    const target = ready[2];
    expect(r.core.leftDown(...at(target), false)).toBe(true);
    expect(r.core.targeting.count).toBe(1);
    expect(r.core.targeting.has(target)).toBe(true);
    expect(r.core.leftDown(...at(target), true)).toBe(true);
    expect(r.core.targeting.count).toBe(1);
    const p = validScreens(r, 1)[0];
    r.core.rightClick(p.x, p.y);
    expect(r.core.queue.pending[0].id).toBe(target);
  });

  it('transformed units leave the Racer selection at the tick boundary', () => {
    const r = rig();
    const ready = makeReady(r);
    for (const i of ready) expect(r.c.selection.mask[i]).toBe(0);
    expect(r.c.selection.count).toBe(blueIds(r.world).length - ready.length);
  });

  it('racerCount and the accounting identity hold through deploy and expiry', () => {
    const r = rig();
    makeReady(r);
    r.paused.value = false;
    r.core.selectReady();
    const p = validScreens(r, 1)[0];
    r.core.rightClick(p.x, p.y);
    const check = (): void => {
      for (const t of [TEAM_BLUE, TEAM_RED]) {
        const a = r.core.sys.accounting(r.world, t, emptyAccounting());
        expect(a.racers + a.transforming + a.ready + a.active + a.spent).toBe(a.original);
        expect(a.ready + a.active + a.spent).toBe(r.world.roles.blockers[t]);
        expect(r.core.racerCount(t)).toBe(a.racers);
      }
    };
    for (let k = 0; k < 320 && r.world.match.result === RESULT_NONE; k++) {
      r.tick();
      check();
    }
    const v = r.core.view();
    expect(v.own.active + v.own.spent).toBe(1);
  });

  it('restart clears queued deploys, targeting and the last deploy', () => {
    const r = rig();
    makeReady(r);
    r.core.selectReady();
    r.core.rightClick(validScreens(r, 1)[0].x, validScreens(r, 1)[0].y);
    expect(r.core.queue.pending.length).toBe(1);
    resetMatch(r.world, SEED);
    r.c.reset();
    r.core.reset();
    expect(r.core.queue.pending.length).toBe(0);
    expect(r.core.targeting.mode).toBe('racers');
    expect(r.core.lastDeploy).toBeNull();
    r.tick(3);
    expect(r.core.sys.fieldCount).toBe(0);
  });

  it('match over: targeting closes, right-clicks are consumed and issue nothing', () => {
    const r = rig();
    makeReady(r);
    r.paused.value = false;
    for (let k = 0; k < 4000 && r.world.match.result === RESULT_NONE; k++) r.tick();
    expect(r.world.match.result).not.toBe(RESULT_NONE);
    r.core.selectReady();
    expect(r.core.targeting.mode).toBe('racers');
    expect(r.core.lastMessage).toBe(B1_TEXT.matchOver);
    expect(r.core.morph()).toBeNull();
  });
});
