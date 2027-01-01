/**
 * Checkpoint B (development-only Blockers prototype): the player action path,
 * the completed-Blocker-only Hold filter (HD-2), queue-aware eligibility and
 * read-only command tracking. Seeded and deterministic; everything goes
 * through the production MatchController command path.
 */
import { describe, expect, it } from 'vitest';
import { buildMatchConfig, MATCH_RULES } from '../../../src/config';
import { RENDER } from '../../../src/config/render';
import { MatchController } from '../../../src/app/match-controller';
import { Camera } from '../../../src/render/camera';
import { PrototypeCore } from '../../../src/dev/blockers/core';
import {
  CMD_HOLD,
  CMD_MORPH,
  createMatch,
  hashOrders,
  hashRoles,
  hashWorld,
  ORDER_HOLD,
  resetMatch,
  RESULT_NONE,
  ROLE_BLOCKER,
  ROLE_RACER,
  step,
  TEAM_BLUE,
  type Command,
  type World,
} from '../../../src/sim';

type Preset = 'squad' | 'tactical' | 'skirmish' | 'battle';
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
  core: PrototypeCore;
  paused: { value: boolean };
  /** Every command given to step() so far. */
  history: Command[];
  tick(n?: number): void;
}

function rig(preset: Preset = 'tactical', seed = SEED): Rig {
  const world = createMatch(buildMatchConfig(preset, 'scaled', { rules: MATCH_RULES }), seed);
  const c = new MatchController(world, camera());
  const paused = { value: true };
  const core = new PrototypeCore({
    controller: c,
    paused: () => paused.value,
    briefing: () => world.tick === 0,
  });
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
        step(world, applied);
        core.afterStep(applied);
      }
    },
  };
}

function select(c: MatchController, ids: number[]): void {
  c.selection.clear();
  for (const i of ids) c.selection.add(i);
}

const blueIds = (w: World, n: number, from = 0): number[] => {
  const out: number[] = [];
  for (let i = 0; i < w.capacity && out.length < n; i++) {
    if (w.team[i] === TEAM_BLUE && i >= from) out.push(i);
  }
  return out;
};

const completed = (w: World, ids: number[]): number[] =>
  ids.filter((i) => w.roles.role[i] === ROLE_BLOCKER && w.roles.morphing[i] === 0);

/** Morphs `ids` and runs until no unit is transforming (max 90 ticks). */
function makeBlockers(r: Rig, ids: number[]): number[] {
  select(r.c, ids);
  r.core.run('morph');
  r.tick();
  for (let k = 0; k < 90 && r.world.roles.morphingCount[TEAM_BLUE] > 0; k++) r.tick();
  return completed(r.world, ids);
}

/** No CMD_HOLD given to step() ever contained a Racer or transforming unit at issue time. */
function holdIdsOf(history: Command[]): number[] {
  return history.filter((h) => h.kind === CMD_HOLD).flatMap((h) => Array.from(h.ids));
}

describe('Checkpoint B: player Hold filter (completed Blockers only)', () => {
  it('H on Racers issues no command and explains why', () => {
    const r = rig();
    select(r.c, blueIds(r.world, 8));
    const before = r.c.queue.pending.length;
    const res = r.core.run('hold');
    expect(res.command).toBeNull();
    expect(r.c.queue.pending.length).toBe(before);
    expect(res.text).toMatch(/Nothing to Hold/);
    expect(res.text).toMatch(/8 Racers/);
  });

  it('B then H in the same tick (paused): the Hold never reaches the transforming units', () => {
    const r = rig();
    const ids = blueIds(r.world, 12);
    select(r.c, ids);
    const m = r.core.run('morph');
    expect(m.command?.kind).toBe(CMD_MORPH);
    const h = r.core.run('hold');
    expect(h.command).toBeNull();
    expect(h.text).toMatch(/Morph queued/);
    expect(r.c.queue.pending.map((p) => p.kind)).toEqual([CMD_MORPH]);
    r.tick();
    // While transforming, H is still refused.
    const h2 = r.core.run('hold');
    expect(h2.command).toBeNull();
    expect(h2.text).toMatch(/still transforming/);
  });

  it('E3-A-type case (Skirmish, seed 20261221): Select All, B, H never sends a Racer Hold', () => {
    const r = rig('skirmish');
    r.c.selectAll();
    r.core.run('morph');
    r.core.run('hold');
    r.tick();
    r.core.run('hold');
    r.tick(60);
    expect(holdIdsOf(r.history)).toEqual([]);
    // Once Blockers are finished, Select All + H holds exactly those, never a Racer.
    r.c.selectAll();
    const h = r.core.run('hold');
    expect(h.command).not.toBeNull();
    r.tick();
    for (const i of holdIdsOf(r.history)) {
      expect(r.world.roles.role[i]).toBe(ROLE_BLOCKER);
    }
    expect(r.core.holdAudit.violations).toBe(0);
    expect(r.core.holdAudit.ids).toBe(h.command!.ids.length);
  });

  it('mixed selection: only completed Blockers are held; the selection is unchanged', () => {
    const r = rig();
    const ids = blueIds(r.world, 6);
    const done = makeBlockers(r, ids);
    expect(done.length).toBeGreaterThan(0);
    const racers = blueIds(r.world, 5, 50).filter((i) => r.world.roles.role[i] === ROLE_RACER);
    select(r.c, [...ids, ...racers]);
    const snapBefore = Array.from(r.c.selection.snapshot());
    const res = r.core.run('hold');
    expect(Array.from(res.command!.ids)).toEqual(done.slice().sort((a, b) => a - b));
    expect(Array.from(r.c.selection.snapshot())).toEqual(snapBefore);
    expect(res.text).toMatch(new RegExp(`${racers.length} Racers`));
    r.tick();
    const rec = r.core.tracker.lastHold!;
    expect(rec.phase).toBe('confirmed');
    expect(rec.confirmed!.accepted).toBe(done.length);
    expect(rec.holdingNow).toBe(done.length);
    for (const i of done) expect(r.world.orders.order[i]).toBe(ORDER_HOLD);
    for (const i of racers) expect(r.world.orders.order[i]).not.toBe(ORDER_HOLD);
  });

  it('B then H with previously completed Blockers in the selection holds only those', () => {
    const r = rig();
    const first = makeBlockers(r, blueIds(r.world, 4));
    const more = blueIds(r.world, 4, 40);
    select(r.c, [...first, ...more]);
    r.paused.value = true;
    r.core.run('morph');
    const h = r.core.run('hold');
    expect(Array.from(h.command!.ids)).toEqual(first.slice().sort((a, b) => a - b));
    r.tick();
    for (const i of more) expect(r.world.orders.order[i]).not.toBe(ORDER_HOLD);
  });

  it('H, H while paused: the second press issues nothing (Hold already queued)', () => {
    const r = rig();
    const done = makeBlockers(r, blueIds(r.world, 5));
    select(r.c, done);
    expect(r.core.run('hold').command).not.toBeNull();
    const again = r.core.run('hold');
    expect(again.command).toBeNull();
    expect(again.text).toMatch(/Hold already queued/);
  });

  for (const between of ['move', 'resume'] as const) {
    it(`H, ${between === 'move' ? 'Move' : 'Resume'}, H in one tick: the Hold counts as accepted then released, the 2nd H is refused (cooldown)`, () => {
      const r = rig();
      const done = makeBlockers(r, blueIds(r.world, 5));
      select(r.c, done);
      const held = r.core.run('hold');
      expect(held.command).not.toBeNull();
      if (between === 'move') {
        r.c.move(r.c.camera.worldToScreenX(1200), r.c.camera.worldToScreenY(1950));
        r.core.noteQueue();
        expect(r.core.lastMessage).toMatch(/released/);
      } else {
        r.core.noteResume(r.c.resume());
      }
      const third = r.core.run('hold');
      expect(third.command).toBeNull();
      expect(third.text).toMatch(/recharging/);
      const acc0 = r.world.roles.holdAccepted[TEAM_BLUE];
      r.tick();
      const rec = r.core.tracker.lastHold!;
      expect(rec.phase).toBe('confirmed');
      // Authoritative: accepted by the simulation, then released in the same tick.
      expect(rec.confirmed!.accepted).toBe(done.length);
      expect(r.world.roles.holdAccepted[TEAM_BLUE] - acc0).toBe(done.length);
      expect(rec.confirmed!.already + rec.confirmed!.cooldown + rec.confirmed!.keepOut).toBe(0);
      expect(rec.releasedSameTick).toBe(done.length);
      expect(rec.holdingNow).toBe(0);
      // After the step the units are recharging: H still refused.
      expect(r.core.run('hold').text).toMatch(/recharging/);
    });
  }

  it('a Hold expires after the configured time and recharges for the configured cooldown', () => {
    const r = rig();
    const done = makeBlockers(r, blueIds(r.world, 4));
    select(r.c, done);
    r.paused.value = false;
    r.core.run('hold');
    const tickRate = r.world.config.sim.tickRate;
    const holdTicks = Math.round(r.world.config.roles.hold.seconds * tickRate);
    const cdTicks = Math.round(r.world.config.roles.hold.cooldownSeconds * tickRate);
    expect(holdTicks).toBe(150);
    expect(cdTicks).toBe(150);
    r.tick(holdTicks + 1);
    const rec = r.core.tracker.lastHold!;
    expect(rec.holdingNow).toBe(0);
    expect(rec.expired).toBe(done.length);
    expect(rec.released).toBe(0);
    expect(r.core.run('hold').command).toBeNull();
    r.tick(cdTicks);
    expect(r.core.run('hold').command).not.toBeNull();
  });
});

describe('Checkpoint B: Morph tracking (confirmed, attributed, never double-counted)', () => {
  it('B, B while paused: the second Morph is confirmed with 0 started; units are counted once', () => {
    const r = rig();
    r.c.selectAll();
    r.core.run('morph');
    r.core.run('morph');
    r.tick();
    const [a, b] = r.core.tracker.morphRecords;
    expect(a.confirmed!.accepted).toBe(30);
    expect(b.confirmed!.accepted).toBe(0);
    expect(a.attributed && b.attributed).toBe(true);
    expect(a.pending + b.pending).toBe(r.world.roles.morphAccepted[TEAM_BLUE]);
    r.tick(90);
    const accounted = a.completed + a.rolledBack + a.pending;
    expect(accounted).toBe(30);
    expect(a.completed).toBe(r.world.roles.morphCompleted[TEAM_BLUE]);
    expect(a.rolledBack).toBe(r.world.roles.morphFailed[TEAM_BLUE]);
  });

  it('overlapping Morph selections in one tick: each converted unit belongs to one command', () => {
    const r = rig();
    const ids = blueIds(r.world, 20);
    select(r.c, ids.slice(0, 12));
    r.core.run('morph');
    select(r.c, ids.slice(6, 20));
    r.core.run('morph');
    r.tick();
    const [a, b] = r.core.tracker.morphRecords;
    expect(a.attributed && b.attributed).toBe(true);
    expect(a.confirmed!.accepted + b.confirmed!.accepted).toBe(
      r.world.roles.morphAccepted[TEAM_BLUE],
    );
    const ua = new Set(a.units);
    for (const i of b.units) expect(ua.has(i)).toBe(false);
    expect(b.confirmed!.already).toBeGreaterThanOrEqual(6 - (12 - a.confirmed!.accepted));
  });

  it('several ticks per rendered frame: afterStep per tick gives the same counts as the simulation', () => {
    const r = rig('battle');
    r.c.selectAll();
    r.paused.value = false;
    r.core.run('morph');
    // A frame that runs 4 ticks, repeatedly.
    for (let f = 0; f < 30; f++) r.tick(4);
    const rec = r.core.tracker.lastMorph!;
    expect(rec.attributed).toBe(true);
    expect(rec.completed).toBe(r.world.roles.morphCompleted[TEAM_BLUE]);
    expect(rec.rolledBack).toBe(r.world.roles.morphFailed[TEAM_BLUE]);
    expect(rec.completed + rec.rolledBack + rec.pending).toBe(rec.confirmed!.accepted);
  });

  it('B on a Blocker-only selection issues nothing', () => {
    const r = rig();
    const done = makeBlockers(r, blueIds(r.world, 3));
    select(r.c, done);
    const res = r.core.run('morph');
    expect(res.command).toBeNull();
    expect(res.text).toMatch(/Only Racers/);
  });
});

describe('Checkpoint B: lifecycle and read-only guarantees', () => {
  it('restart with pending commands: nothing is applied, no stale record survives', () => {
    const r = rig();
    r.c.selectAll();
    const m = r.core.run('morph');
    r.c.reset();
    r.core.reset();
    resetMatch(r.world, SEED);
    r.tick();
    expect(r.world.roles.morphAccepted[TEAM_BLUE]).toBe(0);
    expect(r.core.tracker.lastMorph).toBeNull();
    expect(r.c.confirmed(m.command)).toBeNull();
  });

  it('population change (new world): records are cleared and the new world tracked', () => {
    const r = rig();
    r.c.selectAll();
    r.core.run('morph');
    const w2 = createMatch(buildMatchConfig('squad', 'scaled', { rules: MATCH_RULES }), SEED);
    r.c.setWorld(w2);
    r.core.setWorld(w2);
    expect(r.core.tracker.lastMorph).toBeNull();
    expect(r.core.view().cap).toBe(3);
  });

  it('a result during command processing: outcomes captured, then frozen; later orders refused', () => {
    // Find the untouched result tick, then issue a Morph applied on the deciding step.
    const probe = rig('tactical');
    probe.tick(3000);
    const end = probe.world.match.resultTick;
    expect(end).toBeGreaterThan(0);
    const r = rig('tactical');
    r.tick(end - 1);
    select(r.c, blueIds(r.world, 5));
    r.paused.value = false;
    const m = r.core.run('morph');
    expect(m.command).not.toBeNull();
    r.tick(3000 - r.world.tick);
    expect(r.world.match.result).not.toBe(RESULT_NONE);
    const rec = r.core.tracker.lastMorph!;
    expect(rec.phase).toBe('confirmed');
    expect(r.core.tracker.isFrozen).toBe(true);
    const v = r.core.tracker.version;
    r.core.afterStep([]);
    expect(r.core.tracker.version).toBe(v);
    const late = r.core.run('hold');
    expect(late.command).toBeNull();
    expect(late.text).toMatch(/Match over/);
    expect(r.core.view().frozen).toBe(true);
  });

  it('view() and tracking never change simulation state (hashes equal with and without them)', () => {
    const script = (r: Rig, readOnly: boolean) => {
      select(r.c, blueIds(r.world, 10));
      r.core.run('morph');
      for (let k = 0; k < 120; k++) {
        if (k === 40) {
          select(r.c, blueIds(r.world, 10));
          r.core.run('hold');
        }
        if (readOnly) {
          r.core.view();
          r.core.view();
        }
        r.tick();
      }
    };
    const a = rig();
    const b = rig();
    script(a, true);
    script(b, false);
    expect(hashWorld(a.world)).toBe(hashWorld(b.world));
    expect(hashOrders(a.world)).toBe(hashOrders(b.world));
    expect(hashRoles(a.world)).toBe(hashRoles(b.world));
  });

  it('view() reports role counts, eligibility and Blocker room from the queue-aware claims', () => {
    const r = rig();
    const done = makeBlockers(r, blueIds(r.world, 5));
    const racers = blueIds(r.world, 3, 60);
    select(r.c, [...done, ...racers]);
    let v = r.core.view();
    expect(v.blockers).toBe(done.length);
    expect(v.racers).toBe(racers.length);
    expect(v.canHold).toBe(done.length);
    expect(v.cap).toBe(30);
    expect(v.room).toBe(30 - r.world.roles.blockers[TEAM_BLUE]);
    expect(v.holdEnabled).toBe(true);
    r.core.run('morph');
    v = r.core.view();
    // The queued Morph reserves room and its Racers count as transforming.
    expect(v.room).toBe(30 - r.world.roles.blockers[TEAM_BLUE] - racers.length);
    expect(v.transforming).toBe(racers.length);
  });
});
