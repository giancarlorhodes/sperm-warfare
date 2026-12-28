/** Player input, selection and command-feedback settings (app/render layer; not simulation). */
export const INPUT = {
  /** Click picking: max distance (CSS px) from the cursor to a swimmer's head, plus its body radius. */
  pickRadiusPx: 9,
  /** Pointer travel (CSS px) that turns a press into a drag. */
  dragThresholdPx: 5,
  /** Command log cap per match; beyond it the recording is marked incomplete. */
  maxLoggedCommands: 5000,
  /** Initial playback speed in a player match. */
  matchSpeed: 0.5,
} as const;

/** Selection and order markers (screen-constant sizes in CSS px). */
export const MARKERS = {
  /** Ring texture: a crisp white ring over a thin cyan halo (thin so dense groups stay dotted). */
  ringColor: 0xffffff,
  /**
   * Selection ring tiers by selection size (Playtest 01: a selected army read
   * as one glowing mass). The first tier whose `max` is >= the count applies.
   */
  ringTiers: [
    { max: 1, radiusPx: 8, alpha: 1, tint: 0xffffff },
    { max: 25, radiusPx: 6, alpha: 0.95, tint: 0xffffff },
    { max: 150, radiusPx: 5, alpha: 0.7, tint: 0xffffff },
    { max: Number.POSITIVE_INFINITY, radiusPx: 3.5, alpha: 0.4, tint: 0x9ff3ff },
  ],
  /** Unselected swimmers following a player Move order: a small faint cyan pip. */
  orderPip: { radiusPx: 2.5, alpha: 0.35, tint: 0x39e6ff },
  /** Dashed line from each active Move group's centroid to its destination. */
  orderLine: { color: 0x9ff3ff, alpha: 0.35, widthPx: 1, dashPx: 6, gapPx: 5 },
  /**
   * Drag box (Playtest 01: "very difficult to see"): a 2 px bright border with
   * a thin dark outer edge for contrast on bright swimmers, and a very light fill.
   */
  box: {
    line: 0xe6fdff,
    lineAlpha: 1,
    lineWidthPx: 2,
    edge: 0x001018,
    edgeAlpha: 0.75,
    edgeWidthPx: 1,
    fill: 0x39e6ff,
    fillAlpha: 0.04,
    /** Live count label at the box's lower-right corner. */
    labelColor: 0xe6fdff,
    labelSizePx: 12,
  },
  /**
   * "Nearest to egg" chevron above each army's swimmer nearest to touching the
   * membrane (straight line; not a race prediction). Team colours from RENDER.
   */
  nearest: { sizePx: 7, offsetPx: 10, outline: 0x001018, outlineAlpha: 0.85, alpha: 0.95 },
  /** Highlight around the swimmer(s) that touched the membrane (result). */
  winner: { color: 0xffe8a3, radiusPx: 11, innerRadiusPx: 7, alpha: 1 },
  destColor: 0x9ff3ff,
  destRadiusPx: 14,
  queuedColor: 0xffffff,
  invalidColor: 0xff7a59,
  pingSeconds: 0.45,
  pulseSeconds: 1.2,
} as const;

/** Guide panel (docked help) layout, CSS px. */
export const GUIDE = {
  /** Gap kept between the open guide and the arena when the arena must shift right. */
  gapPx: 12,
} as const;
