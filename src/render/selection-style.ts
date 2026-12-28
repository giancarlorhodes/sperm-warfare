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
