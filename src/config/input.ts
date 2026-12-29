/** Player input, selection and command-feedback settings (app/render layer; not simulation). */
export const INPUT = {
  /**
   * Click picking tolerance (Phase 1C.1A.2). The max cursor distance to a
   * swimmer's head centre is basePx + its body radius + the extra drawn head
   * length of an enlarged preset ((displayScale - 1) x head half-length), all
   * in screen px, clamped to [minPx, maxPx]. At display scale 1 (the internal
   * reference population) this is exactly the pre-1C.1A.2 tolerance (about
   * 10.5 px at 1600x900). It grows with the drawn head, not the whole sprite,
   * so clicking a tail or nearby water still deselects.
   */
  pick: { basePx: 9, minPx: 8, maxPx: 14 },
  /** Pointer travel (CSS px) that turns a press into a drag. */
  dragThresholdPx: 5,
  /** Command log cap per match; beyond it the recording is marked incomplete. */
  maxLoggedCommands: 5000,
  /** Initial playback speed in a player match. */
  matchSpeed: 0.5,
} as const;

/**
 * Selection accent (Phase 1C.1A.2, Playtests 02A/02B: selection visibility D).
 * One meaning per colour: green = selected, cyan = ordered, team colours =
 * nearest-to-egg chevrons, gold = winner. Green contrasts with both armies, the
 * teal tissue, the pink egg and dark water.
 */
export const SELECT_ACCENT = 0x4dff88;

/** Selection and order markers (screen-constant sizes in CSS px). */
export const MARKERS = {
  /**
   * Ring texture layers (baked once, 64 px): a dark outline for contrast on
   * the egg and tissue, a crisp white ring and a thin green halo.
   */
  ring: {
    outline: 'rgba(0, 16, 24, 0.85)',
    white: 'rgba(255, 255, 255, 1)',
    halo: 'rgba(77, 255, 136, 0.55)',
  },
  /**
   * Selection ring tiers by selection size (Playtest 01: a selected army read
   * as one glowing mass). The first tier whose `max` is >= the count applies.
   * Radii are multiplied by the preset display scale (RENDER.presetDisplayScale),
   * so a single selected Squad swimmer gets a 16 px ring.
   */
  ringTiers: [
    { max: 1, radiusPx: 8, alpha: 1, tint: 0xffffff },
    { max: 25, radiusPx: 6.5, alpha: 1, tint: 0xffffff },
    { max: 150, radiusPx: 5, alpha: 0.8, tint: 0xffffff },
    { max: Number.POSITIVE_INFINITY, radiusPx: 3.5, alpha: 0.45, tint: SELECT_ACCENT },
  ],
  /** Unselected swimmers following a player Move order: a small faint cyan pip. */
  orderPip: { radiusPx: 2.5, alpha: 0.35, tint: 0x39e6ff },
  /** Dashed line from each active Move group's centroid to its destination. */
  orderLine: { color: 0x9ff3ff, alpha: 0.35, widthPx: 1, dashPx: 6, gapPx: 5 },
  /**
   * Drag box (Playtests 01, 02A, 02B: hard to see). RTS style, all in CSS px:
   * a dark outer edge, a white outer border, a green inner border, a light
   * green fill and green corner brackets.
   */
  box: {
    edge: 0x001018,
    edgeAlpha: 0.8,
    edgeWidthPx: 1,
    outer: 0xffffff,
    outerAlpha: 1,
    outerWidthPx: 2,
    inner: SELECT_ACCENT,
    innerAlpha: 1,
    innerWidthPx: 1.5,
    fill: SELECT_ACCENT,
    fillAlpha: 0.05,
    bracketPx: 8,
    bracketWidthPx: 2.5,
  },
  /** Live "N selected" badge beside the drag box (dark, nearly opaque, clamped on screen). */
  badge: {
    textColor: 0xeafff2,
    textSizePx: 13,
    background: 0x04131a,
    backgroundAlpha: 0.9,
    outline: SELECT_ACCENT,
    outlineAlpha: 1,
    outlineWidthPx: 1,
    padXPx: 8,
    padYPx: 4,
    radiusPx: 4,
    /** Gap between the pointer corner of the box and the badge. */
    gapPx: 8,
    /** Margin kept from the safe-area edges. */
    marginPx: 4,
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
