/**
 * Fixed-step clock: converts irregular frame times into a whole number of
 * fixed simulation ticks plus an interpolation alpha for rendering.
 *
 * - Frame deltas are clamped (maxFrameDeltaMs), e.g. after a debugger pause.
 * - At most maxCatchUpTicks run per frame; any further backlog is dropped and
 *   counted, avoiding a "spiral of death" when a frame is slow.
 * - pause()/resume() (e.g. on hidden tabs) discard the elapsed gap.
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
  /** Total ticks dropped since creation (reported as lag). */
  droppedTotal = 0;
  private readonly result: ClockAdvance = { ticks: 0, alpha: 0, dropped: 0 };

  constructor(private readonly opts: ClockOptions) {}

  get paused(): boolean {
    return this.pausedFlag;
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
    this.accumulator += delta;
    let ticks = Math.floor(this.accumulator / this.opts.tickMs);
    this.accumulator -= ticks * this.opts.tickMs;
    if (ticks > this.opts.maxCatchUpTicks) {
      r.dropped = ticks - this.opts.maxCatchUpTicks;
      this.droppedTotal += r.dropped;
      ticks = this.opts.maxCatchUpTicks;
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
