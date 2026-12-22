/**
 * Swimmer atlas layout (pure maths; no Pixi, no DOM).
 *
 * Frames are uniform cells in one power-of-two texture:
 *   column = wave phase, row = team * curls + curl.
 * Every frame has the same size and the same head anchor, so particles can
 * switch frames by changing UVs only (vertex data stays static).
 */

export interface AtlasLayout {
  readonly cellWidth: number;
  readonly cellHeight: number;
  readonly gutter: number;
  readonly phases: number;
  readonly curls: number;
  readonly teams: number;
  readonly frameCount: number;
  /** Texture size (powers of two). */
  readonly width: number;
  readonly height: number;
}

export interface AtlasLayoutOptions {
  readonly cellWidth: number;
  readonly cellHeight: number;
  readonly gutter: number;
  readonly phases: number;
  readonly curls: number;
  readonly teams: number;
}

export function isPowerOfTwo(n: number): boolean {
  return n > 0 && Number.isInteger(n) && (n & (n - 1)) === 0;
}

export function nextPowerOfTwo(n: number): number {
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

export function createAtlasLayout(o: AtlasLayoutOptions): AtlasLayout {
  if (!isPowerOfTwo(o.cellWidth) || !isPowerOfTwo(o.cellHeight)) {
    throw new Error('Atlas cells must be power-of-two sized');
  }
  if (o.curls % 2 !== 1) throw new Error('Curl variants must be odd (middle = straight)');
  return {
    ...o,
    frameCount: o.phases * o.curls * o.teams,
    width: nextPowerOfTwo(o.phases * o.cellWidth),
    height: nextPowerOfTwo(o.teams * o.curls * o.cellHeight),
  };
}

export function frameIndex(l: AtlasLayout, team: number, curl: number, phase: number): number {
  return (team * l.curls + curl) * l.phases + phase;
}

/** Top-left pixel of a frame's cell. */
export function frameOrigin(l: AtlasLayout, index: number): { x: number; y: number } {
  const col = index % l.phases;
  const row = (index - col) / l.phases;
  return { x: col * l.cellWidth, y: row * l.cellHeight };
}

/**
 * Highest mip level at which the gutter is still at least one texel, so
 * linear sampling at that level cannot reach a neighbouring frame.
 */
export function maxSafeMipLevel(gutter: number): number {
  return Math.max(0, Math.floor(Math.log2(gutter)));
}

/** Pixel geometry of a swimmer inside a cell (identical for every frame). */
export interface SwimmerCellGeometry {
  /** Total swimmer length in pixels (head front to straight tail tip). */
  readonly length: number;
  readonly headLength: number;
  readonly headWidth: number;
  readonly midLength: number;
  readonly midWidth: number;
  readonly tailLength: number;
  readonly tailBaseWidth: number;
  readonly tailTipWidth: number;
  /** Head centre: the particle anchor and rotation pivot. */
  readonly headCx: number;
  readonly cy: number;
  /** Tail base x (where the midpiece ends). */
  readonly tailBaseX: number;
  /** Largest glow radius around the head that stays inside the content box. */
  readonly glowRadius: number;
  /** Content box (inside the gutter). */
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

export interface SwimmerProportions {
  readonly headLength: number;
  readonly headWidth: number;
  readonly midpieceLength: number;
  readonly midpieceWidth: number;
  readonly tailBaseWidth: number;
  readonly tailTipWidth: number;
}

/** Extra padding inside the content box for the baked glow. */
const GLOW_PAD_FRACTION = 0.06;

export function swimmerCellGeometry(l: AtlasLayout, p: SwimmerProportions): SwimmerCellGeometry {
  const x0 = l.gutter;
  const x1 = l.cellWidth - l.gutter;
  const y0 = l.gutter;
  const y1 = l.cellHeight - l.gutter;
  const pad = (x1 - x0) * GLOW_PAD_FRACTION;
  const length = x1 - x0 - 2 * pad;
  const headLength = length * p.headLength;
  const midLength = length * p.midpieceLength;
  const headCx = x1 - pad - headLength / 2;
  const tailBaseX = headCx - headLength / 2 - midLength;
  return {
    length,
    headLength,
    headWidth: length * p.headWidth,
    midLength,
    midWidth: length * p.midpieceWidth,
    tailLength: length - headLength - midLength,
    tailBaseWidth: length * p.tailBaseWidth,
    tailTipWidth: length * p.tailTipWidth,
    headCx,
    cy: (y0 + y1) / 2,
    tailBaseX,
    glowRadius: Math.min(x1 - headCx, (y1 - y0) / 2),
    x0,
    x1,
    y0,
    y1,
  };
}
