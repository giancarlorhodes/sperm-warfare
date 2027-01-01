/**
 * Blockers prototype visual states (pure; unit-tested). Shape carries the
 * meaning, so no state depends on colour alone:
 *   Racer        -> no overlay (the existing swimmer sprite)
 *   Transforming -> open, gapped growth ring at the CURRENT simulation radius
 *   Blocker      -> solid rimmed disc with an inner notch ring
 *   Held         -> 4-notch anchor ring at the Hold station, shrinking with the
 *                   remaining Hold ticks
 *   Selected     -> corner brackets (Blockers and transforming units), in
 *                   addition to the existing selection ring
 */
import { BLOCKER_VISUALS } from '../../config/blockers-prototype';
import { ORDER_HOLD, ROLE_BLOCKER, type World } from '../../sim';

export const BODY_NONE = 0;
export const BODY_GROWING = 1;
export const BODY_BLOCKER = 2;

/** Body overlay for unit i (BODY_*). */
export function bodyKind(world: World, i: number): number {
  if (world.alive[i] === 0) return BODY_NONE;
  const r = world.roles;
  if (r.morphing[i] === 1) return BODY_GROWING;
  if (r.role[i] === ROLE_BLOCKER && r.body[i] === 1) return BODY_BLOCKER;
  return BODY_NONE;
}

/** True when unit i is holding (anchor shown). */
export function isHeld(world: World, i: number): boolean {
  return world.alive[i] === 1 && world.orders.order[i] === ORDER_HOLD;
}

/** Morph progress in [0, 1]. */
export function morphFraction(progressTicks: number, morphTicks: number): number {
  return Math.min(1, Math.max(0, progressTicks / Math.max(1, morphTicks)));
}

export function growthAlpha(fraction: number): number {
  const v = BLOCKER_VISUALS;
  return Math.min(1, v.growthAlphaBase + v.growthAlphaGain * fraction);
}

/** Remaining Hold in [0, 1] (1: just started, 0: expiring). */
export function holdFraction(holdUntil: number, tick: number, holdTicks: number): number {
  return Math.min(1, Math.max(0, (holdUntil - tick) / Math.max(1, holdTicks)));
}

/** Anchor gap (CSS px) outside the body / selection ring for a remaining-Hold fraction. */
export function anchorGapPx(fraction: number): number {
  const v = BLOCKER_VISUALS;
  return v.anchorGapMinPx + (v.anchorGapMaxPx - v.anchorGapMinPx) * fraction;
}

/**
 * Screen radii (CSS px) of the nested cues, inside out: body, the existing
 * selection ring (if selected), the Hold anchor (if held), the brackets (if
 * selected). Each cue stays visible outside the previous one.
 */
export function cueRadiiPx(
  bodyPx: number,
  selectedRingPx: number,
  held: boolean,
  holdFrac: number,
): { anchor: number; bracket: number } {
  const base = Math.max(bodyPx, selectedRingPx);
  const anchor = held ? base + anchorGapPx(holdFrac) : base;
  return { anchor, bracket: anchor + BLOCKER_VISUALS.bracketGapPx };
}

/**
 * Drawn overlay radius (world units) for a simulation radius and the preset
 * display scale; `minWorld` (the minimum on-screen radius in world units) only
 * enlarges very small bodies.
 */
export function drawRadius(simRadius: number, displayScale: number, minWorld = 0): number {
  return Math.max(simRadius * displayScale * BLOCKER_VISUALS.bodyScale, minWorld);
}

/** Bracket alpha for a selection of `count` units. */
export function bracketAlpha(count: number): number {
  for (const t of BLOCKER_VISUALS.bracketTiers) if (count <= t.max) return t.alpha;
  return BLOCKER_VISUALS.bracketTiers[BLOCKER_VISUALS.bracketTiers.length - 1].alpha;
}

/** 0xRRGGBB mixed towards white by t in [0, 1]. */
export function lighten(color: number, t: number): number {
  const ch = (shift: number): number => {
    const c = (color >> shift) & 0xff;
    return Math.round(c + (255 - c) * t) << shift;
  };
  return ch(16) | ch(8) | ch(0);
}
