/**
 * Selection and order marker styling rules (pure, no PixiJS; unit-tested).
 * The selection layer applies them per particle.
 */
import { MARKERS } from '../config/input';
import { ORDER_MOVE } from '../sim';

export type RingTier = (typeof MARKERS.ringTiers)[number];

/** Ring tier for a selection of `count` swimmers (fainter and smaller as groups grow). */
export function ringTier(count: number): RingTier {
  for (const t of MARKERS.ringTiers) if (count <= t.max) return t;
  return MARKERS.ringTiers[MARKERS.ringTiers.length - 1];
}

export const MARK_NONE = 0;
export const MARK_SELECTED = 1;
export const MARK_ORDERED = 2;

/**
 * Marker for one friendly swimmer: selected wins over ordered; only player
 * Move orders get a pip (internal recovery moves are not player orders).
 */
export function markerKind(selected: boolean, order: number): number {
  if (selected) return MARK_SELECTED;
  return order === ORDER_MOVE ? MARK_ORDERED : MARK_NONE;
}

/** Screen radius (CSS px) of a selection ring: the tier radius times the preset display scale. */
export function ringRadiusPx(tier: RingTier, displayScale: number): number {
  return tier.radiusPx * Math.max(1, displayScale);
}

/**
 * Badge text. A plain drag: "25 selected" (the selection after release).
 * Shift-additive: "25 selected (+5)" = the total after release, then the newly
 * added unique swimmers (the selection is a mask, so nothing counts twice).
 */
export function badgeText(total: number, added: number | null): string {
  return added === null ? `${total} selected` : `${total} selected (+${added})`;
}

export interface ScreenRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * Badge position (top-left, CSS px) for a drag box whose pointer corner is
 * (box.x1, box.y1). Prefers the outside of the pointer corner, flips to the
 * other side when that would leave the safe area, then clamps inside it.
 */
export function badgePlacement(
  box: { x0: number; y0: number; x1: number; y1: number },
  w: number,
  h: number,
  safe: ScreenRect,
  gap: number,
  margin: number,
): { x: number; y: number } {
  const right = box.x1 >= box.x0;
  const down = box.y1 >= box.y0;
  const lo = { x: safe.x0 + margin, y: safe.y0 + margin };
  const hi = { x: safe.x1 - margin - w, y: safe.y1 - margin - h };
  let x = right ? box.x1 + gap : box.x1 - gap - w;
  if (x < lo.x || x > hi.x) x = right ? box.x1 - gap - w : box.x1 + gap;
  let y = down ? box.y1 + gap : box.y1 - gap - h;
  if (y < lo.y || y > hi.y) y = down ? box.y1 - gap - h : box.y1 + gap;
  return {
    x: Math.min(Math.max(x, lo.x), Math.max(lo.x, hi.x)),
    y: Math.min(Math.max(y, lo.y), Math.max(lo.y, hi.y)),
  };
}
