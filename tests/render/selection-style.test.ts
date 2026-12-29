import { describe, expect, it } from 'vitest';
import { MARKERS, SELECT_ACCENT } from '../../src/config/input';
import { RENDER } from '../../src/config/render';
import {
  badgePlacement,
  badgeText,
  MARK_NONE,
  MARK_ORDERED,
  MARK_SELECTED,
  markerKind,
  ringRadiusPx,
  ringTier,
} from '../../src/render/selection-style';
import { ORDER_MOVE, ORDER_NONE, ORDER_RECOVER } from '../../src/sim';

describe('selection ring tiers (Playtest 01: big selections read as a glowing mass)', () => {
  it('single, small, medium and army tiers by selection size', () => {
    expect(ringTier(1)).toBe(MARKERS.ringTiers[0]);
    expect(ringTier(2)).toBe(MARKERS.ringTiers[1]);
    expect(ringTier(25)).toBe(MARKERS.ringTiers[1]);
    expect(ringTier(26)).toBe(MARKERS.ringTiers[2]);
    expect(ringTier(150)).toBe(MARKERS.ringTiers[2]);
    expect(ringTier(151)).toBe(MARKERS.ringTiers[3]);
    expect(ringTier(10_000)).toBe(MARKERS.ringTiers[3]);
  });

  it('rings get smaller and fainter as the selection grows', () => {
    const tiers = [1, 10, 100, 1000].map(ringTier);
    for (let k = 1; k < tiers.length; k++) {
      expect(tiers[k].radiusPx).toBeLessThan(tiers[k - 1].radiusPx);
      expect(tiers[k].alpha).toBeLessThanOrEqual(tiers[k - 1].alpha);
    }
  });
});

describe('order pips', () => {
  it('selected wins over ordered; only player Move orders get a pip, never internal recovery', () => {
    expect(markerKind(true, ORDER_MOVE)).toBe(MARK_SELECTED);
    expect(markerKind(true, ORDER_NONE)).toBe(MARK_SELECTED);
    expect(markerKind(false, ORDER_MOVE)).toBe(MARK_ORDERED);
    expect(markerKind(false, ORDER_RECOVER)).toBe(MARK_NONE);
    expect(markerKind(false, ORDER_NONE)).toBe(MARK_NONE);
  });

  it('the drag box has a dark edge, a 2 px white outer, a green inner border, light fill and brackets', () => {
    const b = MARKERS.box;
    expect(b.edgeWidthPx).toBe(1);
    expect(b.outer).toBe(0xffffff);
    expect(b.outerWidthPx).toBeGreaterThanOrEqual(2);
    expect(b.outerAlpha).toBe(1);
    expect(b.inner).toBe(SELECT_ACCENT);
    expect(b.innerWidthPx).toBe(1.5);
    expect(b.fillAlpha).toBeLessThan(0.08);
    expect(b.bracketPx).toBe(8);
    expect(SELECT_ACCENT).toBe(0x4dff88);
  });
});

describe('selection rings scale with the preset display scale (Phase 1C.1A.2)', () => {
  it('a single selected Squad swimmer gets a 16 px ring; reference stays 8 px', () => {
    expect(ringRadiusPx(ringTier(1), RENDER.presetDisplayScale.squad)).toBe(16);
    expect(ringRadiusPx(ringTier(1), 1)).toBe(8);
    expect(ringRadiusPx(ringTier(500), RENDER.presetDisplayScale.battle)).toBeCloseTo(
      3.5 * 1.15,
      9,
    );
  });
  it('never shrinks below the base radius', () => {
    expect(ringRadiusPx(ringTier(1), 0.5)).toBe(8);
  });
});

describe('selection badge text', () => {
  it('plain drag: "N selected"; additive: "T selected (+A)"', () => {
    expect(badgeText(25, null)).toBe('25 selected');
    expect(badgeText(0, null)).toBe('0 selected');
    expect(badgeText(25, 5)).toBe('25 selected (+5)');
    expect(badgeText(20, 0)).toBe('20 selected (+0)');
  });
});

describe('badgePlacement (clamped to the safe area)', () => {
  const safe = { x0: 0, y0: 50, x1: 1600, y1: 850 };
  const W = 110;
  const H = 24;
  const G = MARKERS.badge.gapPx;
  const M = MARKERS.badge.marginPx;
  const inside = (p: { x: number; y: number }, s = safe) => {
    expect(p.x).toBeGreaterThanOrEqual(s.x0 + M);
    expect(p.x + W).toBeLessThanOrEqual(s.x1 - M);
    expect(p.y).toBeGreaterThanOrEqual(s.y0 + M);
    expect(p.y + H).toBeLessThanOrEqual(s.y1 - M);
  };
  it('sits outside the pointer corner for each drag direction', () => {
    // down-right: below-right of the pointer
    expect(badgePlacement({ x0: 400, y0: 300, x1: 600, y1: 500 }, W, H, safe, G, M)).toEqual({
      x: 600 + G,
      y: 500 + G,
    });
    // up-left: above-left of the pointer
    expect(badgePlacement({ x0: 600, y0: 500, x1: 400, y1: 300 }, W, H, safe, G, M)).toEqual({
      x: 400 - G - W,
      y: 300 - G - H,
    });
    // down-left and up-right
    expect(badgePlacement({ x0: 600, y0: 300, x1: 400, y1: 500 }, W, H, safe, G, M)).toEqual({
      x: 400 - G - W,
      y: 500 + G,
    });
    expect(badgePlacement({ x0: 400, y0: 500, x1: 600, y1: 300 }, W, H, safe, G, M)).toEqual({
      x: 600 + G,
      y: 300 - G - H,
    });
  });
  it('flips at the right and bottom edges and stays inside', () => {
    const p = badgePlacement({ x0: 1300, y0: 600, x1: 1590, y1: 845 }, W, H, safe, G, M);
    expect(p).toEqual({ x: 1590 - G - W, y: 845 - G - H });
    inside(p);
  });
  it('flips at the left and top edges (under the top HUD bar) and stays inside', () => {
    const p = badgePlacement({ x0: 300, y0: 300, x1: 5, y1: 55 }, W, H, safe, G, M);
    expect(p).toEqual({ x: 5 + G, y: 55 + G });
    inside(p);
  });
  it('never overlaps the open guide', () => {
    const guide = { ...safe, x0: 340 };
    for (const x1 of [0, 200, 345, 400, 900]) {
      for (const y1 of [50, 300, 850]) {
        inside(badgePlacement({ x0: 700, y0: 400, x1, y1 }, W, H, guide, G, M), guide);
      }
    }
  });
  it('a pointer outside the viewport is clamped inside', () => {
    inside(badgePlacement({ x0: 800, y0: 400, x1: 2000, y1: 1200 }, W, H, safe, G, M));
    inside(badgePlacement({ x0: 800, y0: 400, x1: -500, y1: -500 }, W, H, safe, G, M));
  });
});
