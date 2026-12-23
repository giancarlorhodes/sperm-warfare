/**
 * Fixed-step clock: converts irregular frame times into a whole number of
 * fixed simulation ticks plus an interpolation alpha for rendering.
 *
 * - Frame deltas are clamped (maxFrameDeltaMs), e.g. after a debugger pause.
 * - At most maxCatchUpTicks run per frame; any further backlog is dropped and
 *   counted, avoiding a "spiral of death" when a frame is slow.
 * - pause()/resume() (e.g. on hidden tabs) discard the elapsed gap.
 * - speed (playback rate) scales how fast real time fills the accumulator,
 *   i.e. how many FIXED ticks are consumed per second. The tick length never
 *   changes, so the same number of ticks gives the same simulation result at
 *   every speed. The catch-up cap scales with speed (2x needs 2x the ticks).
 *
 * Time is injected (`now` in ms), so the clock is testable without a browser.
 */
export interface ClockOptions {
  readonly tickMs: number;
  readonly maxCatchUpTicks: number;
  readonly maxFrameDeltaMs: number;
}

export interface ClockAdvance {
  /** Simulation ticks to run this frame. */
  ticks: number;
  /** Interpolation factor in [0, 1) between the previous and current tick. */
  alpha: number;
  /** Ticks dropped this frame because of the catch-up cap. */
  dropped: number;
}

export class FixedStepClock {
  private accumulator = 0;
  private last: number | null = null;
  private pausedFlag = false;
  private speedValue = 1;
  /** Total ticks dropped since creation or the last reset() (reported as lag). */
  droppedTotal = 0;
  private readonly result: ClockAdvance = { ticks: 0, alpha: 0, dropped: 0 };

  constructor(private readonly opts: ClockOptions) {}

  get paused(): boolean {
    return this.pausedFlag;
  }

  /** Playback rate (simulated seconds per real second). Must be > 0. */
  get speed(): number {
    return this.speedValue;
  }

  set speed(value: number) {
    if (!(value > 0) || !Number.isFinite(value)) throw new Error(`Invalid clock speed ${value}`);
    this.speedValue = value;
  }

  /** Discards any partial tick, the frame history and the dropped-tick count (used on restart). */
  reset(): void {
    this.accumulator = 0;
    this.last = null;
    this.droppedTotal = 0;
  }

  /** Call once per rendered frame. The returned object is reused (no allocation). */
  advance(now: number): ClockAdvance {
    const r = this.result;
    r.ticks = 0;
    r.dropped = 0;
    if (this.last === null || this.pausedFlag) {
      this.last = now;
      r.alpha = this.accumulator / this.opts.tickMs;
      return r;
    }
    const delta = Math.min(Math.max(now - this.last, 0), this.opts.maxFrameDeltaMs);
    this.last = now;
    this.accumulator += delta * this.speedValue;
    let ticks = Math.floor(this.accumulator / this.opts.tickMs);
    this.accumulator -= ticks * this.opts.tickMs;
    const cap = Math.ceil(this.opts.maxCatchUpTicks * Math.max(1, this.speedValue));
    if (ticks > cap) {
      r.dropped = ticks - cap;
      this.droppedTotal += r.dropped;
      ticks = cap;
    }
    r.ticks = ticks;
    r.alpha = this.accumulator / this.opts.tickMs;
    return r;
  }

  pause(): void {
    this.pausedFlag = true;
  }

  /** Resumes without "catching up" the time spent paused. */
  resume(now: number): void {
    this.pausedFlag = false;
    this.last = now;
  }
}
