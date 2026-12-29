/**
 * Tactical preset (Phase 1C.1A.1): 100 swimmers per army at the default body
 * size and physics. Outcomes are measured separately from the 1,000-per-army
 * reference (no shared pinned ticks); see TASKS.md 1C.1A.1 for the table.
 *
 * Everything is driven through the production selection and command
 * pipeline (MatchController -> CommandQueue -> step); nothing writes state.
 */
import { describe, expect, it } from 'vitest';
import { buildMatchConfig, MATCH_RULES, PLAYABLE_PRESETS } from '../../src/config';
import { LANE_CHANNEL, LANE_FLANK } from '../../src/config/arena';
import { RENDER } from '../../src/config/render';
import { MatchController } from '../../src/app/match-controller';
import { Camera } from '../../src/render/camera';
import {
  createMatch,
  hashOrders,
  hashResult,
  hashWorld,
  resetMatch,
  RESULT_BLUE,
  RESULT_DRAW,
  RESULT_NONE,
  RESULT_RED,
  step,
  TEAM_BLUE,
  TEAM_RED,
} from '../../src/sim';

const config = buildMatchConfig('tactical', 'scaled', { rules: MATCH_RULES });
const SEEDS = [20261221, 1, 2, 3, 4, 5, 6, 7];

function camera(): Camera {
  const cam = new Camera(4000, 2400, RENDER.arenaFitMargin);
  cam.setViewport(1600, 900);
  cam.setInsets(70, 70);
  return cam;
}

type Script = (c: MatchController, cam: Camera) => void;
const at = (cam: Camera, x: number, y: number): [number, number] => [
  cam.worldToScreenX(x),
  cam.worldToScreenY(y),
];
const CORNER_CUT: Script = (c, cam) => {
  c.box(...at(cam, 1300, 2000), ...at(cam, 1720, 2360), false);
  c.move(...at(cam, 2000, 1500));
};
const ALL_FLANK: Script = (c, cam) => {
  c.selectAll();
  c.move(...at(cam, 330, 1300));
};

function play(seed: number, script?: Script) {
  const w = createMatch(config, seed);
  const cam = camera();
  const c = new MatchController(w, cam);
  script?.(c, cam);
  while (w.match.result === RESULT_NONE && w.tick < 3000) step(w, c.commandsForStep());
  return { w, c, result: w.match.result, tick: w.match.resultTick };
}

describe('tactical preset (100 per army)', () => {
  it('is 100 per army at the default body size, and is offered by the closed preset list', () => {
    expect(PLAYABLE_PRESETS.tactical).toEqual({ perTeam: 100, racerScale: 1 });
    // Phase 1C.1A.2: the closed playable list is exactly these four.
    expect(Object.keys(PLAYABLE_PRESETS)).toEqual(['squad', 'tactical', 'skirmish', 'battle']);
    expect(config.racer).toEqual(buildMatchConfig('reference', 'scaled').racer);
    const w = createMatch(config, 1);
    expect(w.perTeam).toBe(100);
    expect(w.capacity).toBe(200);
  });

  it('splits lanes 50/50, spawns inside the region and mirrors Red exactly', () => {
    const w = createMatch(config, 3);
    const lanes = [0, 0];
    const s = w.arena.spawn[TEAM_BLUE];
    for (let i = 0; i < w.perTeam; i++) {
      lanes[w.lane[i]]++;
      expect(w.posX[i]).toBeGreaterThanOrEqual(s.x0);
      expect(w.posX[i]).toBeLessThanOrEqual(s.x1);
      expect(w.posY[i]).toBeGreaterThanOrEqual(s.y0);
      expect(w.posY[i]).toBeLessThanOrEqual(s.y1);
      const r = w.perTeam + i;
      expect(w.team[r]).toBe(TEAM_RED);
      expect(w.posX[r]).toBeCloseTo(w.arena.width - w.posX[i], 3);
      expect(w.posY[r]).toBe(w.posY[i]);
    }
    expect(lanes[LANE_CHANNEL]).toBe(50);
    expect(lanes[LANE_FLANK]).toBe(50);
  });

  it('Ctrl+A selects all 100; restart equals a fresh match', () => {
    const w = createMatch(config, 4);
    const c = new MatchController(w, camera());
    c.selectAll();
    expect(c.selection.count).toBe(100);
    for (let k = 0; k < 200; k++) step(w, c.commandsForStep());
    resetMatch(w, 4);
    const fresh = createMatch(config, 4);
    expect([hashWorld(w), hashOrders(w), hashResult(w)]).toEqual([
      hashWorld(fresh),
      hashOrders(fresh),
      hashResult(fresh),
    ]);
  });

  it('is deterministic: the same seed and commands give identical hashes and results', () => {
    const a = play(5, CORNER_CUT);
    const b = play(5, CORNER_CUT);
    expect(a.tick).toBe(b.tick);
    expect([hashWorld(a.w), hashOrders(a.w), hashResult(a.w)]).toEqual([
      hashWorld(b.w),
      hashOrders(b.w),
      hashResult(b.w),
    ]);
  });

  // Measured robustness (not pinned ticks): 8 full races per strategy.
  it(
    'untouched races end; corner-cut wins and all-flank loses on at least 6 of 8 seeds',
    { timeout: 60_000 },
    () => {
      const untouched = SEEDS.map((s) => play(s).result);
      expect(
        untouched.every((r) => r === RESULT_DRAW || r === RESULT_BLUE || r === RESULT_RED),
      ).toBe(true);
      const wins = SEEDS.filter((s) => play(s, CORNER_CUT).result === RESULT_BLUE).length;
      const losses = SEEDS.filter((s) => play(s, ALL_FLANK).result === RESULT_RED).length;
      expect(wins).toBeGreaterThanOrEqual(6);
      expect(losses).toBeGreaterThanOrEqual(6);
    },
  );
});
