/**
 * Per-unit swimming animation state (render side only; pure maths, no Pixi).
 *
 * - phase: position in the tail beat cycle, [0, 1).
 * - beat: the unit's own beat frequency (Hz), seeded from (seed, unit ID), so
 *   tails never beat in sync.
 * - curl: smoothed turn bend in [-1, 1], driven by the simulation heading
 *   change, so tails trail behind turns instead of rotating rigidly.
 *
 * The simulation never reads this state: it is advanced with real frame time
 * and cannot affect simulation outcomes.
 */
import { hash32 } from '../sim';

export interface SwimConfig {
  readonly beatHz: number;
  readonly beatVariation: number;
  readonly idleBeat: number;
  readonly fullCurlTurn: number;
  readonly curlSmoothing: number;
  readonly maxStep: number;
}

export interface SwimState {
  readonly phase: Float32Array;
  readonly beat: Float32Array;
  readonly curl: Float32Array;
}

const U32 = 4294967296;

export function createSwimState(capacity: number): SwimState {
  return {
    phase: new Float32Array(capacity),
    beat: new Float32Array(capacity),
    curl: new Float32Array(capacity),
  };
}

/** Deterministic per-unit variation from the match seed and unit ID. */
export function seedSwimState(state: SwimState, seed: number, cfg: SwimConfig): void {
  for (let i = 0; i < state.phase.length; i++) {
    const h1 = hash32((Math.imul(i, 0x9e3779b1) ^ seed) >>> 0);
    const h2 = hash32(h1 ^ 0x85ebca6b);
    state.phase[i] = h1 / U32;
    state.beat[i] = cfg.beatHz * (1 + cfg.beatVariation * (2 * (h2 / U32) - 1));
    state.curl[i] = 0;
  }
}

export function wrap01(x: number): number {
  return x - Math.floor(x);
}

/** Turn signal in [-1, 1] from one tick's heading change (positive = turning toward +perpendicular). */
export function turnSignal(
  prevHx: number,
  prevHy: number,
  hx: number,
  hy: number,
  fullCurlTurn: number,
): number {
  const cross = prevHx * hy - prevHy * hx;
  const s = cross / fullCurlTurn;
  return s > 1 ? 1 : s < -1 ? -1 : s;
}

/**
 * Advances unit i by dt seconds (clamped to cfg.maxStep). The beat slows
 * when the unit is slow (speedRatio = speed / maxSpeed).
 */
export function stepSwim(
  state: SwimState,
  i: number,
  dt: number,
  speedRatio: number,
  targetCurl: number,
  cfg: SwimConfig,
): void {
  if (dt <= 0) return;
  const step = dt > cfg.maxStep ? cfg.maxStep : dt;
  const r = speedRatio < 0 ? 0 : speedRatio > 1 ? 1 : speedRatio;
  const rate = state.beat[i] * (cfg.idleBeat + (1 - cfg.idleBeat) * r);
  state.phase[i] = wrap01(state.phase[i] + rate * step);
  const k = 1 - Math.exp(-step / cfg.curlSmoothing);
  state.curl[i] += (targetCurl - state.curl[i]) * k;
}

export function phaseIndex(phase: number, phases: number): number {
  const p = Math.floor(wrap01(phase) * phases);
  return p >= phases ? phases - 1 : p;
}

/** Maps curl in [-1, 1] to a variant index; the middle index is straight. */
export function curlIndex(curl: number, curls: number): number {
  const c = Math.round(((curl + 1) / 2) * (curls - 1));
  return c < 0 ? 0 : c >= curls ? curls - 1 : c;
}

/** Curl amount in [-1, 1] drawn for variant index c. */
export function curlForIndex(c: number, curls: number): number {
  return curls === 1 ? 0 : (2 * c) / (curls - 1) - 1;
}
