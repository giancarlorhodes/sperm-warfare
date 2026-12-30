/**
 * Phase 1C.1A.3 Corrective Checkpoint A.1 (Codex review A5): B and H feedback
 * distinguishes queued intent from the simulation's confirmed result, and
 * never promises the same units or cap slots twice.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildMatchConfig, MATCH_RULES, ROLES } from '../../src/config';
import { RENDER } from '../../src/config/render';
import { MatchController } from '../../src/app/match-controller';
import { Camera } from '../../src/render/camera';
import {
  blockerSlotsLeft,
  createMatch,
  hashOrders,
  hashRoles,
  hashWorld,
  resetMatch,
  step,
  TEAM_BLUE,
  type Command,
} from '../../src/sim';

function camera(): Camera {
  const cam = new Camera(4000, 2400, RENDER.arenaFitMargin);
  cam.setViewport(1600, 900);
  cam.setInsets(70, 70);
  return cam;
}
const config = (preset: 'squad' | 'tactical') =>
  buildMatchConfig(preset, 'scaled', { rules: MATCH_RULES });

describe('A5: queued role-command feedback', () => {
  for (const [preset, cap] of [
    ['squad', 3],
    ['tactical', 30],
  ] as const) {
    it(`${preset}: paused Select All, B, B queues ${cap} then 0 more; ${cap} are confirmed`, () => {
      const w = createMatch(config(preset), 20261221);
      const c = new MatchController(w, camera());
      c.selectAll();
      const first = c.morph();
      const second = c.morph();
      expect(first.accepted).toBe(cap);
      expect(first.capacity).toBe(first.requested - cap);
      expect(second.accepted).toBe(0);
      // Codex A.1 follow-up: reasons mirror the simulation's exact reservations
      // (the cap units are already claimed; the rest are over capacity).
      expect(second.already).toBe(cap);
      expect(second.capacity).toBe(second.requested - cap);
      expect(second.keepOut).toBe(0);
      step(w, c.commandsForStep());
      expect(w.roles.morphAccepted[TEAM_BLUE]).toBe(cap);
      const conf = c.confirmed(second.command);
      expect(conf?.accepted).toBe(0);
      expect(conf?.already).toBe(second.already);
      expect(conf?.capacity).toBe(second.capacity);
    });
  }
});

describe('A5: confirmed outcomes and pending claims', () => {
  it('confirmed() reads the simulation record after the step (null while queued)', () => {
    const w = createMatch(config('squad'), 20261221);
    const c = new MatchController(w, camera());
    c.selectAll();
    const q = c.morph();
    expect(q.status).toBe('queued');
    expect(c.confirmed(q.command)).toBeNull();
    step(w, c.commandsForStep());
    const done = c.confirmed(q.command);
    expect(done?.status).toBe('confirmed');
    expect(done?.accepted).toBe(3);
    expect(done?.capacity).toBe(done!.requested - 3 - done!.keepOut - done!.already);
  });

  it('overlapping selections: the second press only promises units not already claimed', () => {
    const w = createMatch(config('tactical'), 20261221);
    const c = new MatchController(w, camera());
    // Hold: first the first 10 units, then the first 20 (10 already claimed).
    c.selection.clear();
    for (let i = 0; i < 10; i++) c.selection.add(i);
    expect(c.hold().accepted).toBe(10);
    for (let i = 10; i < 20; i++) c.selection.add(i);
    const second = c.hold();
    expect(second.accepted).toBe(10);
    expect(second.already).toBe(10);
    step(w, c.commandsForStep());
    expect(w.roles.holdAccepted[TEAM_BLUE]).toBe(20);
  });

  it('Morph + Hold queued in one tick, and a Move between Holds predicts the cooldown', () => {
    const w = createMatch(config('tactical'), 20261221);
    const c = new MatchController(w, camera());
    c.selection.clear();
    for (let i = 0; i < 5; i++) c.selection.add(i);
    const m = c.morph();
    const h = c.hold();
    expect(m.accepted).toBe(5);
    expect(h.accepted).toBe(5);
    expect(c.move(800, 450).command).not.toBeNull();
    const again = c.hold();
    expect(again.accepted).toBe(0);
    expect(again.cooldown).toBe(5);
    step(w, c.commandsForStep());
    expect(c.confirmed(m.command)?.accepted).toBe(5);
    expect(c.confirmed(h.command)?.accepted).toBe(5);
    const conf = c.confirmed(again.command);
    expect(conf?.accepted).toBe(0);
    expect(conf?.cooldown).toBe(5);
  });

  it('more than 32 role commands: evicted records are null, never another command', () => {
    const w = createMatch(config('tactical'), 20261221);
    const c = new MatchController(w, camera());
    const issued: Command[] = [];
    for (let k = 0; k < 40; k++) {
      c.selection.clear();
      c.selection.add(k);
      const f = c.hold();
      issued.push(f.command!);
      step(w, c.commandsForStep());
    }
    const size = ROLES.commandLogSize;
    for (let k = 0; k < 40; k++) {
      const f = c.confirmed(issued[k]);
      if (k < 40 - size) expect(f).toBeNull();
      else {
        expect(f?.accepted).toBe(1);
        expect(f?.command?.seq).toBe(issued[k].seq);
      }
    }
  });

  it('restart: sequence numbers restart, and an earlier match is never confirmed', () => {
    const w = createMatch(config('squad'), 20261221);
    const c = new MatchController(w, camera());
    c.selectAll();
    const before = c.morph();
    step(w, c.commandsForStep());
    expect(c.confirmed(before.command)?.accepted).toBe(3);
    resetMatch(w, 20261221);
    c.reset();
    // Same seq (1) in the new match: nothing applied yet, so nothing confirmed.
    expect(c.confirmed(before.command)).toBeNull();
    c.selectAll();
    const after = c.morph();
    expect(after.command?.seq).toBe(before.command?.seq);
    expect(after.accepted).toBe(3);
    expect(c.confirmed(after.command)).toBeNull();
    // Codex A.1 follow-up: after the new match APPLIES its own seq 1, the old
    // command must still not be confirmed (it would read the new record).
    step(w, c.commandsForStep());
    expect(c.confirmed(after.command)?.accepted).toBe(3);
    expect(c.confirmed(before.command)).toBeNull();
  });

  it('restart (Codex case): click unit 0 only, Morph, step; the old command stays unconfirmed', () => {
    const w = createMatch(config('squad'), 20261221);
    const cam = camera();
    const c = new MatchController(w, cam);
    c.selectAll();
    const old = c.morph();
    step(w, c.commandsForStep());
    expect(c.confirmed(old.command)?.accepted).toBe(3);
    resetMatch(w, 20261221);
    c.reset();
    c.click(cam.worldToScreenX(w.posX[0]), cam.worldToScreenY(w.posY[0]), false);
    expect(c.selection.count).toBe(1);
    const fresh = c.morph();
    step(w, c.commandsForStep());
    expect(c.confirmed(fresh.command)?.accepted).toBe(1);
    expect(c.confirmed(old.command)).toBeNull();
  });

  it('setWorld: commands issued for another world are never confirmed', () => {
    const w = createMatch(config('squad'), 20261221);
    const c = new MatchController(w, camera());
    c.selectAll();
    const old = c.morph();
    step(w, c.commandsForStep());
    const w2 = createMatch(config('squad'), 20261221);
    c.setWorld(w2);
    c.selectAll();
    c.morph();
    step(w2, c.commandsForStep());
    expect(c.confirmed(old.command)).toBeNull();
  });

  it('once the cap is used by confirmed morphs, the next prediction promises 0', () => {
    const w = createMatch(config('squad'), 20261221);
    const c = new MatchController(w, camera());
    c.selectAll();
    c.morph();
    step(w, c.commandsForStep());
    expect(blockerSlotsLeft(w, TEAM_BLUE)).toBe(0);
    c.selectAll();
    expect(c.morph().accepted).toBe(0);
  });
});

describe('A.1.1 (FC-R): prediction never mutates the world', () => {
  for (const preset of ['squad', 'tactical'] as const) {
    it(`${preset}: paused B, B, H, Move, Resume, B leave every hash and scratch array unchanged`, () => {
      const w = createMatch(config(preset), 20261221);
      for (let t = 0; t < 40; t++) step(w);
      const c = new MatchController(w, camera());
      const r = w.roles;
      const snap = () => [
        hashWorld(w),
        hashRoles(w),
        hashOrders(w),
        Array.from(r.rankIds).join(','),
        Array.from(r.rankKey).join(','),
        Array.from(r.cmdSeq).join(','),
        Array.from(r.cmdAccepted).join(','),
        Array.from(r.cmdRejected).join(','),
      ];
      const ref = snap();
      c.selectAll();
      c.morph();
      expect(snap()).toEqual(ref);
      c.morph();
      expect(snap()).toEqual(ref);
      c.hold();
      expect(snap()).toEqual(ref);
      c.move(800, 450);
      c.resume();
      c.morph();
      expect(snap()).toEqual(ref);
    });
  }

  it('source scan: the controller never writes simulation arrays', () => {
    // Code only: comments may name simulation arrays.
    const src = readFileSync('src/app/match-controller.ts', 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    expect(src).not.toMatch(
      /\b(world|w|r|roles|o|orders)\.[A-Za-z]+\[[^\]]+\]\s*(=[^=]|\+\+|--|\+=|-=|\|=|&=)/,
    );
    expect(src).not.toMatch(/\.(rankIds|rankKey)\b/);
  });
});
