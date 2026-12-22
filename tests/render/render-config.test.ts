import { describe, expect, it } from 'vitest';
import { RENDER, RENDER_QUALITY } from '../../src/config/render';
import { isPowerOfTwo } from '../../src/render/atlas-layout';

/** WCAG relative luminance of '#rrggbb'. */
function luminance(hex: string): number {
  const v = parseInt(hex.slice(1), 16);
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin((v >> 16) & 255) + 0.7152 * lin((v >> 8) & 255) + 0.0722 * lin(v & 255);
}

describe('render configuration', () => {
  it('gives both armies comparable brightness (body, highlight, tail within 10%)', () => {
    const [cyan, amber] = RENDER.swimmer.palette;
    for (const key of ['body', 'highlight', 'tail'] as const) {
      const a = luminance(cyan[key]);
      const b = luminance(amber[key]);
      expect(Math.abs(a - b) / Math.max(a, b)).toBeLessThan(0.1);
    }
  });

  it('keeps teamColors in sync with the swimmer palette', () => {
    RENDER.swimmer.palette.forEach((p, team) => {
      expect(RENDER.teamColors[team]).toBe(parseInt(p.body.slice(1), 16));
    });
  });

  it('defines valid quality levels with LOW no more detailed than HIGH', () => {
    const { high, low } = RENDER_QUALITY;
    for (const q of [high, low]) {
      expect(q.curls % 2).toBe(1);
      expect(isPowerOfTwo(q.phases)).toBe(true);
      // Beat frequency must not alias: at 60 fps each frame advances < 1 phase step.
      expect((RENDER.swim.beatHz * (1 + RENDER.swim.beatVariation)) / 60).toBeLessThanOrEqual(
        1 / q.phases,
      );
    }
    for (const key of [
      'phases',
      'curls',
      'ambientFar',
      'ambientNear',
      'eggGranules',
      'tissueCells',
    ] as const) {
      expect(low[key]).toBeLessThanOrEqual(high[key]);
    }
    expect(RENDER.quality).toBe('high');
  });

  it('enlarges swimmers visually only, within a sane range', () => {
    expect(RENDER.swimmer.visualScale).toBeGreaterThanOrEqual(1);
    expect(RENDER.swimmer.visualScale).toBeLessThanOrEqual(2);
    const p = RENDER.swimmer;
    expect(p.headLength + p.midpieceLength).toBeLessThan(0.5);
  });

  it('uses power-of-two atlas cells and a crease fillet no larger than a racer body', () => {
    expect(isPowerOfTwo(RENDER.atlas.cellWidth)).toBe(true);
    expect(isPowerOfTwo(RENDER.atlas.cellHeight)).toBe(true);
    expect(RENDER.obstacle.filletRadius).toBeLessThanOrEqual(5);
    const insets = RENDER.obstacle.layers.map(([d]) => d);
    expect(insets[0]).toBe(0);
    expect([...insets].sort((a, b) => a - b)).toEqual(insets);
  });
});
