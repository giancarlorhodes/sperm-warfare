import { describe, expect, it } from 'vitest';
import { MatchController } from '../../src/app/match-controller';
import { buildMatchConfig, MATCH_RULES } from '../../src/config';
import { INPUT } from '../../src/config/input';
import { PLAYABLE_PRESETS, type PopulationName, type PresetName } from '../../src/config/presets';
import { RENDER } from '../../src/config/render';
import { pickTolerancePx } from '../../src/input/selection';
import { Camera } from '../../src/render/camera';
import { createMatch, STATE_SWIMMING, TEAM_BLUE, TEAM_RED } from '../../src/sim';
import { referenceCamera } from '../gameplay/helpers';

const SEED = 20261221;
const PRESETS = Object.keys(PLAYABLE_PRESETS) as PresetName[];

function setup(population: PopulationName, cam: Camera = referenceCamera()) {
  const w = createMatch(buildMatchConfig(population, 'scaled', { rules: MATCH_RULES }), SEED);
  const c = new MatchController(w, cam);
  c.displayScale =
    population in RENDER.presetDisplayScale
      ? RENDER.presetDisplayScale[population as PresetName]
      : 1;
  const tolPx = pickTolerancePx(cam.scale, w.config.racer, c.displayScale);
  /** Screen position of unit i (alpha 1 at tick 0 = its position). */
  const at = (i: number): [number, number] => [
    cam.worldToScreenX(w.posX[i]),
    cam.worldToScreenY(w.posY[i]),
  ];
  /** Independent expectation: nearest Cyan swimmer within the tolerance, ties to the lower ID. */
  const expected = (sx: number, sy: number): number => {
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < w.capacity; i++) {
      if (w.team[i] !== TEAM_BLUE || w.alive[i] !== 1 || w.state[i] !== STATE_SWIMMING) continue;
      const [x, y] = at(i);
      const d = Math.hypot(x - sx, y - sy);
      if (d <= tolPx + 1e-9 && d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  };
  const clickAt = (sx: number, sy: number): number => {
    c.click(sx, sy, false);
    if (c.selection.count === 0) return -1;
    for (let i = 0; i < w.capacity; i++) if (c.selection.mask[i] === 1) return i;
    return -1;
  };
  /** Cyan swimmers sorted by distance (px) to their nearest Cyan neighbour, most isolated first. */
  const isolation = (): { i: number; gap: number }[] => {
    const out: { i: number; gap: number }[] = [];
    for (let i = 0; i < w.capacity; i++) {
      if (w.team[i] !== TEAM_BLUE) continue;
      let g = Infinity;
      for (let j = 0; j < w.capacity; j++) {
        if (j === i || w.team[j] !== TEAM_BLUE) continue;
        const [a, b] = at(i);
        const [x, y] = at(j);
        g = Math.min(g, Math.hypot(a - x, b - y));
      }
      out.push({ i, gap: g });
    }
    return out.sort((p, q) => q.gap - p.gap);
  };
  return { w, c, cam, tolPx, at, expected, clickAt, isolation };
}

describe('click tolerance (Phase 1C.1A.2)', () => {
  it('is unchanged for the internal reference population (pre-1C.1A.2 formula, about 10.5 px)', () => {
    const cam = referenceCamera();
    const racer = buildMatchConfig('reference').racer;
    const tol = pickTolerancePx(cam.scale, racer, 1);
    expect(tol).toBeCloseTo(INPUT.pick.basePx + racer.radius * cam.scale, 12);
    expect(tol).toBeGreaterThan(10.4);
    expect(tol).toBeLessThan(10.6);
  });

  it('grows with the drawn head only, stays within [minPx, maxPx] and is ordered by display scale', () => {
    const cam = referenceCamera();
    const racer = buildMatchConfig('tactical').racer;
    const t = PRESETS.map((p) => pickTolerancePx(cam.scale, racer, RENDER.presetDisplayScale[p]));
    expect(t[0]).toBeCloseTo(12.18, 2); // squad: 12.18 px at 1600x900 (not 18)
    for (const v of t) {
      expect(v).toBeGreaterThanOrEqual(INPUT.pick.minPx);
      expect(v).toBeLessThanOrEqual(INPUT.pick.maxPx);
    }
    expect([...t].sort((a, b) => b - a)).toEqual(t);
    // The upper bound bites only at extreme zoom. The lower bound is a defensive
    // floor: basePx (9) already exceeds minPx (8), so a tiny scale gives ~basePx.
    expect(pickTolerancePx(10, racer, 2)).toBe(INPUT.pick.maxPx);
    expect(pickTolerancePx(0.001, racer, 2)).toBeCloseTo(INPUT.pick.basePx, 1);
    expect(pickTolerancePx(0.001, racer, 2)).toBeGreaterThanOrEqual(INPUT.pick.minPx);
  });

  describe.each(PRESETS)('%s', (preset) => {
    it('clicking directly on a swimmer selects it', () => {
      const s = setup(preset);
      for (const { i } of s.isolation().slice(0, 3)) {
        expect(s.clickAt(...s.at(i))).toBe(i);
      }
    });

    it('selects within the tolerance and deselects beyond it (empty water)', () => {
      const s = setup(preset);
      const lone = s.isolation()[0];
      // Needs a swimmer with no Cyan neighbour inside 2 x tolerance + 2 px.
      if (lone.gap > 2 * s.tolPx + 2) {
        const [x, y] = s.at(lone.i);
        expect(s.clickAt(x + s.tolPx - 1, y)).toBe(lone.i);
        expect(s.clickAt(x - (s.tolPx - 1), y)).toBe(lone.i);
      }
      for (let k = 0; k < 4; k++) {
        const [x, y] = s.at(lone.i);
        const a = (k * Math.PI) / 2;
        const sx = x + Math.cos(a) * (s.tolPx + 1);
        const sy = y + Math.sin(a) * (s.tolPx + 1);
        expect(s.clickAt(sx, sy)).toBe(s.expected(sx, sy));
      }
      // Open water near the egg at tick 0: nothing there, so a click deselects.
      s.c.selectAll();
      expect(s.clickAt(s.cam.worldToScreenX(2000), s.cam.worldToScreenY(900))).toBe(-1);
      expect(s.c.selection.count).toBe(0);
    });

    it('between two neighbours the nearer wins; the exact midpoint goes to the lower ID', () => {
      const s = setup(preset);
      // The closest Cyan pair.
      const iso = s.isolation();
      const a = iso[iso.length - 1].i;
      let b = -1;
      let bd = Infinity;
      for (let j = 0; j < s.w.capacity; j++) {
        if (j === a || s.w.team[j] !== TEAM_BLUE) continue;
        const d = Math.hypot(s.at(a)[0] - s.at(j)[0], s.at(a)[1] - s.at(j)[1]);
        if (d < bd) [bd, b] = [d, j];
      }
      const [ax, ay] = s.at(a);
      const [bx, by] = s.at(b);
      const near = (t: number): [number, number] => [ax + (bx - ax) * t, ay + (by - ay) * t];
      expect(s.clickAt(...near(0.3))).toBe(s.expected(...near(0.3)));
      expect(s.clickAt(...near(0.7))).toBe(s.expected(...near(0.7)));
      const mid = near(0.5);
      const got = s.clickAt(...mid);
      if (bd / 2 <= s.tolPx) expect([a, b]).toContain(got);
      expect(got).toBe(s.expected(...mid));
    });

    it('never selects an opposing swimmer, even when clicking right on it', () => {
      const s = setup(preset);
      for (let i = 0; i < s.w.capacity; i++) {
        if (s.w.team[i] !== TEAM_RED) continue;
        const got = s.clickAt(...s.at(i));
        expect(got).toBe(s.expected(...s.at(i)));
        if (got >= 0) expect(s.w.team[got]).toBe(TEAM_BLUE);
      }
    });

    it('picks the same swimmer at the same world point after a Guide inset change and a resize', () => {
      const s = setup(preset);
      const targets = s
        .isolation()
        .slice(0, 5)
        .map((t) => t.i);
      const pickWorld = (i: number): number => s.clickAt(...s.at(i));
      const before = targets.map(pickWorld);
      s.cam.setLeftInset(324);
      expect(targets.map(pickWorld)).toEqual(before);
      s.cam.setViewport(1500, 900);
      expect(targets.map(pickWorld)).toEqual(before);
      s.cam.setLeftInset(0);
      s.cam.setViewport(1024, 700);
      // A smaller camera changes the tolerance in world units, but a click right on
      // a swimmer still selects it.
      expect(targets.map(pickWorld)).toEqual(targets);
    });
  });
});
