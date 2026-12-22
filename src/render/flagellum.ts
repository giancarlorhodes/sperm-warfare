/**
 * Traveling-wave flagellum model (pure maths; no Pixi, no DOM).
 *
 * The tail centreline in tail-local coordinates: the base is at (0, 0) where
 * the tail joins the midpiece, and the tail extends towards -x. For
 * normalised arc position s in [0, 1] (0 = base, 1 = tip):
 *
 *   lateral(s) = L * ( A * env(s) * sin(2*pi*(k*s - phase))  +  curl * B * s^2 )
 *   env(s)     = s * (e0 + (1 - e0) * s)
 *
 * - env(0) = 0: the tail is always attached to the head, and the amplitude
 *   grows towards the tip.
 * - As `phase` increases, points of constant wave phase move to larger s:
 *   the wave travels from the head towards the tip.
 * - `curl` in [-1, 1] bends the whole tail (it trails behind turns).
 * - x is integrated so that each segment keeps its arc length (the tail
 *   does not stretch as it bends).
 *
 * Periodic in phase with period 1, so the last atlas phase flows into the first.
 */

export interface FlagellumShape {
  /** Lateral amplitude at the tip, as a fraction of the tail length. */
  readonly amplitude: number;
  /** Envelope factor e0 near the base (0..1). */
  readonly envelopeBase: number;
  /** Wavelengths along the tail. */
  readonly wavelengths: number;
  /** Tip offset at full curl, as a fraction of the tail length. */
  readonly curlBend: number;
  /** Polyline segments. */
  readonly segments: number;
}

const TWO_PI = Math.PI * 2;

/** Lateral displacement (fraction of tail length) at arc position s. */
export function tailLateral(s: number, phase: number, curl: number, shape: FlagellumShape): number {
  const env = s * (shape.envelopeBase + (1 - shape.envelopeBase) * s);
  return (
    shape.amplitude * env * Math.sin(TWO_PI * (shape.wavelengths * s - phase)) +
    curl * shape.curlBend * s * s
  );
}

/**
 * Writes segments + 1 centreline points (base first) into outX / outY, in
 * the same units as `length`.
 */
export function tailCenterline(
  phase: number,
  curl: number,
  length: number,
  shape: FlagellumShape,
  outX: Float64Array,
  outY: Float64Array,
): void {
  const n = shape.segments;
  const ds = length / n;
  const minDx = ds * 0.25;
  let x = 0;
  let prevY = 0;
  outX[0] = 0;
  outY[0] = 0;
  for (let k = 1; k <= n; k++) {
    const y = length * tailLateral(k / n, phase, curl, shape);
    const dy = y - prevY;
    x -= Math.sqrt(Math.max(ds * ds - dy * dy, minDx * minDx));
    outX[k] = x;
    outY[k] = y;
    prevY = y;
  }
}

/** Tail half-width at arc position s (linear taper from base to tip). */
export function tailHalfWidth(s: number, baseWidth: number, tipWidth: number): number {
  return (baseWidth + (tipWidth - baseWidth) * s) * 0.5;
}
