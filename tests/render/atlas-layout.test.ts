import { describe, expect, it } from 'vitest';
import { RENDER, RENDER_QUALITY } from '../../src/config/render';
import {
  createAtlasLayout,
  frameIndex,
  frameOrigin,
  isPowerOfTwo,
  maxSafeMipLevel,
  nextPowerOfTwo,
  swimmerCellGeometry,
  type AtlasLayout,
} from '../../src/render/atlas-layout';
import { tailCenterline, tailHalfWidth } from '../../src/render/flagellum';
import { curlForIndex } from '../../src/render/swim-anim';

function layoutFor(name: 'high' | 'low'): AtlasLayout {
  const q = RENDER_QUALITY[name];
  return createAtlasLayout({
    ...RENDER.atlas,
    phases: q.phases,
    curls: q.curls,
    teams: RENDER.swimmer.palette.length,
  });
}

describe('atlas layout', () => {
  it('has 16 phases x 5 curls x 2 teams = 160 frames at HIGH in a power-of-two texture', () => {
    const l = layoutFor('high');
    expect(l.frameCount).toBe(160);
    expect(isPowerOfTwo(l.width)).toBe(true);
    expect(isPowerOfTwo(l.height)).toBe(true);
    expect([l.width, l.height]).toEqual([1024, 512]);
  });

  it('maps every (team, curl, phase) to a unique, in-bounds, non-overlapping cell', () => {
    for (const name of ['high', 'low'] as const) {
      const l = layoutFor(name);
      const seen = new Set<string>();
      for (let team = 0; team < l.teams; team++) {
        for (let c = 0; c < l.curls; c++) {
          for (let p = 0; p < l.phases; p++) {
            const i = frameIndex(l, team, c, p);
            expect(i).toBeGreaterThanOrEqual(0);
            expect(i).toBeLessThan(l.frameCount);
            const o = frameOrigin(l, i);
            expect(o.x % l.cellWidth).toBe(0);
            expect(o.y % l.cellHeight).toBe(0);
            expect(o.x + l.cellWidth).toBeLessThanOrEqual(l.width);
            expect(o.y + l.cellHeight).toBeLessThanOrEqual(l.height);
            const key = `${o.x},${o.y}`;
            expect(seen.has(key)).toBe(false);
            seen.add(key);
          }
        }
      }
      expect(seen.size).toBe(l.frameCount);
    }
  });

  it('rejects non-power-of-two cells and even curl counts', () => {
    expect(() =>
      createAtlasLayout({ ...RENDER.atlas, cellWidth: 60, phases: 16, curls: 5, teams: 2 }),
    ).toThrow();
    expect(() => createAtlasLayout({ ...RENDER.atlas, phases: 16, curls: 4, teams: 2 })).toThrow();
    expect(nextPowerOfTwo(640)).toBe(1024);
  });

  it('keeps a gutter of at least 4 px and caps mips where the gutter is still >= 1 texel', () => {
    expect(RENDER.atlas.gutter).toBeGreaterThanOrEqual(4);
    expect(maxSafeMipLevel(4)).toBe(2);
    expect(maxSafeMipLevel(8)).toBe(3);
    expect(RENDER.atlas.maxMipLevel).toBeLessThanOrEqual(maxSafeMipLevel(RENDER.atlas.gutter));
  });

  it('draws every frame inside its cell content box (no clipping into the gutter)', () => {
    const l = layoutFor('high');
    const g = swimmerCellGeometry(l, RENDER.swimmer);
    const n = RENDER.flagellum.segments;
    const x = new Float64Array(n + 1);
    const y = new Float64Array(n + 1);
    for (let c = 0; c < l.curls; c++) {
      for (let p = 0; p < l.phases; p++) {
        tailCenterline(
          p / l.phases,
          curlForIndex(c, l.curls),
          g.tailLength,
          RENDER.flagellum,
          x,
          y,
        );
        for (let k = 0; k <= n; k++) {
          const hw = tailHalfWidth(k / n, g.tailBaseWidth, g.tailTipWidth);
          expect(g.tailBaseX + x[k] - hw).toBeGreaterThanOrEqual(g.x0);
          expect(g.cy + y[k] + hw).toBeLessThanOrEqual(g.y1);
          expect(g.cy + y[k] - hw).toBeGreaterThanOrEqual(g.y0);
        }
      }
    }
    // Head and its glow stay inside too.
    expect(g.headCx + g.headLength / 2).toBeLessThanOrEqual(g.x1);
    expect(g.headCx + g.glowRadius).toBeLessThanOrEqual(g.x1);
    expect(g.cy + g.glowRadius).toBeLessThanOrEqual(g.y1);
  });

  it('uses one head anchor for every frame, in the head (right) part of the cell', () => {
    const l = layoutFor('high');
    const g = swimmerCellGeometry(l, RENDER.swimmer);
    const ax = g.headCx / l.cellWidth;
    expect(ax).toBeGreaterThan(0.7);
    expect(ax).toBeLessThan(1);
    expect(g.cy / l.cellHeight).toBe(0.5);
    // Geometry depends only on the layout and proportions, never on the frame.
    expect(swimmerCellGeometry(l, RENDER.swimmer)).toEqual(g);
    expect(g.headLength + g.midLength + g.tailLength).toBeCloseTo(g.length, 9);
  });
});
