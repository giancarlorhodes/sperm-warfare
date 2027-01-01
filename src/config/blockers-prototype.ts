/**
 * Development-only Blockers prototype (Phase 1C.1A.3, Checkpoint B): visual
 * and HUD tunables. Imported only from src/dev/blockers/, which production
 * builds exclude, so none of this ships publicly.
 */
export const BLOCKER_VISUALS = {
  /** Baked texture size (px) of each overlay shape. */
  texturePx: 128,
  /**
   * Overlay radius = simulation radius x the preset display scale x this.
   * Display scale and this factor are the same render-only inflation the
   * swimmer sprites get (RENDER.swimmer.visualScale), so a Blocker keeps its
   * physical 2:1 size ratio to a drawn Racer.
   */
  bodyScale: 1.35,
  /** Minimum on-screen body radius (CSS px) so Blockers stay readable at large populations. */
  minBodyPx: 6,
  /** Growth ring: alpha = base + gain x morph progress (0..1). */
  growthAlphaBase: 0.5,
  growthAlphaGain: 0.6,
  /** Growth ring colour: team colour mixed towards white by this fraction. */
  growthLighten: 0.45,
  /** Completed Blocker disc alpha. */
  bodyAlpha: 0.95,
  /**
   * Hold anchor: drawn OUTSIDE the body and the selection ring, at a screen
   * gap (CSS px) that shrinks from `anchorGapMaxPx` (Hold just started) to
   * `anchorGapMinPx` (expiring), so it reads at every population and zoom.
   */
  anchorGapMaxPx: 11,
  anchorGapMinPx: 3,
  anchorTint: 0xffffff,
  anchorAlpha: 0.9,
  /** Selected-Blocker corner brackets: gap (CSS px) outside the outermost other cue. */
  bracketGapPx: 4,
  /** Bracket alpha by selection size (like the selection ring tiers): large selections fade. */
  bracketTiers: [
    { max: 25, alpha: 1 },
    { max: 150, alpha: 0.55 },
    { max: Number.POSITIVE_INFINITY, alpha: 0.35 },
  ],
} as const;

export const PROTOTYPE_HUD = {
  /** Minimum wall-clock interval (ms) between panel model refreshes when nothing changed. */
  refreshMs: 200,
  /** Panel compact layout below this viewport width (CSS px). */
  compactBelowPx: 1400,
  /** Panel width (CSS px). */
  widthPx: 262,
} as const;
