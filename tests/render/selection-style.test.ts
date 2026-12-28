import { describe, expect, it } from 'vitest';
import { MARKERS } from '../../src/config/input';
import {
  MARK_NONE,
  MARK_ORDERED,
  MARK_SELECTED,
  markerKind,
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

  it('the drag box border is at least 2 px with a lighter fill than before (0.08)', () => {
    expect(MARKERS.box.lineWidthPx).toBeGreaterThanOrEqual(2);
    expect(MARKERS.box.lineAlpha).toBe(1);
    expect(MARKERS.box.fillAlpha).toBeLessThan(0.08);
  });
});
