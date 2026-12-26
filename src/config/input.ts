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
  ringRadiusPx: 6,
  ringColor: 0xffffff,
  /** Above this many selected units the rings are drawn smaller and fainter. */
  largeSelection: 150,
  ringAlpha: 0.9,
  ringAlphaLarge: 0.45,
  ringScaleLarge: 0.7,
  boxFill: 0x39e6ff,
  boxFillAlpha: 0.08,
  boxLine: 0x9ff3ff,
  boxLineAlpha: 0.85,
  destColor: 0x9ff3ff,
  destRadiusPx: 14,
  queuedColor: 0xffffff,
  invalidColor: 0xff7a59,
  pingSeconds: 0.45,
  pulseSeconds: 1.2,
} as const;
