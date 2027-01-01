/**
 * Checkpoint B.1 (development-only prototype, `?blockers=2`): Teleporting
 * Blockers and freeze fields. INITIAL PROTOTYPE VALUES approved by the human
 * (SW-B1-04B decisions D2/D3); not balance-tested. Imported only by the
 * opt-in simulation extension (src/sim/ext/freeze-field.ts) and the B.1
 * prototype, so production builds tree-shake it away.
 */
export const FREEZE_FIELD = {
  /** Field radius in world units (the full circle, also through tissue). */
  radius: 100,
  /** Active field lifetime from deployment (simulated seconds). */
  lifetimeSeconds: 10,
  /** Each captured enemy Racer is immobilised this long (simulated seconds). */
  freezeSeconds: 5,
  /** After a thaw no field can capture that Racer for this long (simulated seconds). */
  escapeSeconds: 2,
  /**
   * Extra egg clearance beyond the Blocker keep-out ring: the field centre
   * must be at least keepOutRadius + radius + this from the egg centre.
   * 0 gives the approved 315 + 100 = 415 wu (decision D3).
   */
  eggExtraClearance: 0,
  /** Deploy outcomes kept for player feedback (not read by the rules, not hashed). */
  outcomeLogSize: 32,
} as const;

/** Render / HUD tunables of the B.1 prototype (development only). */
export const B1_VISUALS = {
  texturePx: 128,
  /** Ready marker ring radius as a multiple of the drawn Blocker body. */
  readyRingScale: 1.45,
  readyPulseHz: 0.8,
  readyPulseMin: 0.55,
  /** Targeting preview fill and rim. */
  previewFill: 0x4fe3ff,
  previewFillAlpha: 0.14,
  previewRimAlpha: 0.95,
  previewRimPx: 2,
  invalidColor: 0xff4d4d,
  /** Field perimeter dash count and countdown arc gap (screen px). */
  fieldDashes: 24,
  fieldRimPx: 2,
  fieldArcGapPx: 4,
  fieldArcPx: 3,
  fieldFillAlpha: 0.06,
  queuedAlpha: 0.7,
  /** Deploy pulse duration (render seconds). */
  pulseSeconds: 0.3,
  /** Fade of thaw / expiry cues (render seconds). */
  fadeSeconds: 0.4,
  iceColor: 0xdff6ff,
  /** Snowflake size relative to the drawn Racer body, with a screen-px floor. */
  iceScale: 2.4,
  iceMinPx: 10,
  /** Screen px of the hexagon pick tolerance. */
  pickPx: 14,
  /** Panel refresh throttle and layout (CSS px). */
  refreshMs: 200,
  compactBelowPx: 1400,
  widthPx: 280,
} as const;
