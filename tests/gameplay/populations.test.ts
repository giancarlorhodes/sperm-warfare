/**
 * Phase 1C.1A.2: the four playable populations, through the real production
 * pipeline (MatchController selection and orders -> command queue -> step()).
 * No test writes simulation state. Exact result ticks are reported in
 * architecture.md, not pinned here; the 1,000-per-army reference gate lives in
 * playtest.test.ts and is unchanged.
 */
import { describe, expect, it } from 'vitest';
import { MatchController } from '../../src/app/match-controller';
import { nearestToMembrane } from '../../src/app/race-feedback';
import { buildMatchConfig, MATCH_RULES } from '../../src/config';
import { LANE_CHANNEL, LANE_FLANK } from '../../src/config/arena';
import { PLAYABLE_PRESETS, type PresetName } from '../../src/config/presets';
import type { Camera } from '../../src/render/camera';
import {
  createMatch,
  hashOrders,
  hashResult,
  hashWorld,
  resetMatch,
  RESULT_BLUE,
  RESULT_NONE,
  RESULT_RED,
  step,
  TEAM_BLUE,
  TEAM_RED,
  type World,
} from '../../src/sim';
import { referenceCamera } from './helpers';

const PRESETS = Object.keys(PLAYABLE_PRESETS) as PresetName[];
const SEEDS = [20261221, 1, 2, 3];
const cfg = (p: PresetName) => buildMatchConfig(p, 'scaled', { rules: MATCH_RULES });

type Script = (c: MatchController, cam: Camera, w: World) => void;
const at = (cam: Camera, x: number, y: number): [number, number] => [
  cam.worldToScreenX(x),
  cam.worldToScreenY(y),
];
/** A human-achievable attempt to improve the outcome: the channel-side group cuts the corner. */
const CORNER_CUT: Script = (c, cam) => {
  c.box(...at(cam, 1300, 2000), ...at(cam, 1720, 2360), false);
  c.move(...at(cam, 2000, 1500));
};
/** A deliberately poor order: the whole army to the far flank. */
const POOR_FLANK: Script = (c, cam) => {
  c.selectAll();
  c.move(...at(cam, 330, 1300));
};
/** Individual selection: click Cyan's swimmer nearest to the egg and send it mid-channel. */
const SINGLE: Script = (c, cam, w) => {
  const i = nearestToMembrane(w, TEAM_BLUE);
  c.click(...at(cam, w.posX[i], w.posY[i]), false);
  c.move(...at(cam, 2000, 1500));
};

function play(p: PresetName, seed: number, script?: Script) {
  const w = createMatch(cfg(p), seed);
  const cam = referenceCamera();
  const c = new MatchController(w, cam);
  script?.(c, cam, w);
  const selected = c.selection.count;
  const ordered = c.queue.pending.length;
  let commandTickActive = -1;
  while (w.match.result === RESULT_NONE && w.tick < 9000) {
    step(w, c.commandsForStep());
    if (commandTickActive < 0 && w.orders.activeMoves[TEAM_BLUE] > 0) commandTickActive = w.tick;
  }
  return {
    w,
    c,
    selected,
    ordered,
    commandTickActive,
    result: w.match.result,
    tick: w.match.resultTick,
  };
}

describe.each(PRESETS)('playable preset %s', (p) => {
  const n = PLAYABLE_PRESETS[p].perTeam;

  it(`has ${n} per army, 50/50 lanes, valid mirrored spawns and stable IDs`, () => {
    const w = createMatch(cfg(p), 20261221);
    expect(w.perTeam).toBe(n);
    expect(w.capacity).toBe(2 * n);
    const lanes = [0, 0];
    const s = w.arena.spawn[TEAM_BLUE];
    for (let i = 0; i < n; i++) {
      expect(w.team[i]).toBe(TEAM_BLUE);
      lanes[w.lane[i]]++;
      expect(w.posX[i]).toBeGreaterThanOrEqual(s.x0);
      expect(w.posX[i]).toBeLessThanOrEqual(s.x1);
      expect(w.posY[i]).toBeGreaterThanOrEqual(s.y0);
      expect(w.posY[i]).toBeLessThanOrEqual(s.y1);
      const r = n + i;
      expect(w.team[r]).toBe(TEAM_RED);
      expect(w.posX[r]).toBeCloseTo(w.arena.width - w.posX[i], 3);
      expect(w.posY[r]).toBe(w.posY[i]);
    }
    expect(lanes[LANE_CHANNEL]).toBe(n / 2);
    expect(lanes[LANE_FLANK]).toBe(n / 2);
    // Stable IDs: the same seed always produces the same unit at the same index.
    expect(hashWorld(createMatch(cfg(p), 20261221))).toBe(hashWorld(w));
  });

  it('Ctrl+A selects the whole army; repeated restarts equal a fresh match', () => {
    const w = createMatch(cfg(p), 4);
    const c = new MatchController(w, referenceCamera());
    for (let k = 0; k < 3; k++) {
      c.selectAll();
      expect(c.selection.count).toBe(n);
      c.move(...at(c.camera, 2000, 1500));
      for (let t = 0; t < 60; t++) step(w, c.commandsForStep());
      resetMatch(w, 4);
      c.reset();
      expect(c.selection.count).toBe(0);
      const fresh = createMatch(cfg(p), 4);
      expect([hashWorld(w), hashOrders(w), hashResult(w)]).toEqual([
        hashWorld(fresh),
        hashOrders(fresh),
        hashResult(fresh),
      ]);
    }
  });

  it(
    'feasibility: untouched ends; corner-cut usually wins; the poor flank order usually loses',
    { timeout: 120_000 },
    () => {
      let wins = 0;
      let losses = 0;
      for (const seed of SEEDS) {
        const u = play(p, seed);
        expect(u.result).not.toBe(RESULT_NONE);
        const cut = play(p, seed, CORNER_CUT);
        expect(cut.selected).toBeGreaterThan(0);
        expect(cut.commandTickActive).toBe(1); // queued at tick 0, applied on the first step
        if (cut.result === RESULT_BLUE) wins++;
        const poor = play(p, seed, POOR_FLANK);
        expect(poor.selected).toBe(n);
        if (poor.result === RESULT_RED) losses++;
      }
      // Measured 4/4 for both at every preset (architecture.md); D10 threshold 3/4.
      expect(wins).toBeGreaterThanOrEqual(3);
      expect(losses).toBeGreaterThanOrEqual(3);
    },
  );

  it('individual and group orders are accepted through the command pipeline', () => {
    const one = play(p, 20261221, SINGLE);
    expect(one.selected).toBe(1);
    expect(one.ordered).toBe(1);
    expect(one.commandTickActive).toBe(1);
    expect(one.result).not.toBe(RESULT_NONE);
  });
});
