/**
 * Demonstration lifecycle (app layer, outside the simulation).
 *
 *   running --(arrived >= threshold, or simulated time >= maxSeconds)--> observing
 *   observing --(observeSeconds of simulated time)--> restart (if autoRestart)
 *
 * With autoRestart off, the cycle ends in 'complete' and the simulation keeps
 * running (orbits continue) until the user restarts.
 *
 * Everything is measured in simulation ticks, so the countdown stops while
 * paused and runs faster or slower with playback speed. The simulation keeps
 * stepping during observation, so orbits and late arrivals continue.
 */
export type DemoPhase = 'running' | 'observing' | 'complete';

export interface LifecycleConfig {
  readonly autoRestart: boolean;
  readonly arrivalThreshold: number;
  readonly maxSeconds: number;
  readonly observeSeconds: number;
  readonly tickRate: number;
}

export class DemoLifecycle {
  private phaseValue: DemoPhase = 'running';
  private endTick = -1;

  constructor(private config: LifecycleConfig) {}

  get phase(): DemoPhase {
    return this.phaseValue;
  }

  get autoRestart(): boolean {
    return this.config.autoRestart;
  }

  /**
   * Changing autoRestart mid-cycle takes effect immediately. Turning it on
   * after a completed cycle starts a fresh observation countdown at `tick`.
   */
  setAutoRestart(on: boolean, tick: number): void {
    this.config = { ...this.config, autoRestart: on };
    if (this.phaseValue === 'complete' && on) {
      this.phaseValue = 'observing';
      this.endTick = tick;
    } else if (this.phaseValue === 'observing' && !on) {
      this.phaseValue = 'complete';
    }
  }

  /** Back to 'running' (after a restart). */
  reset(): void {
    this.phaseValue = 'running';
    this.endTick = -1;
  }

  /**
   * Call after the simulation has advanced (any number of ticks). Returns true
   * when the app should restart now.
   */
  update(tick: number, arrived: number, total: number): boolean {
    const c = this.config;
    if (this.phaseValue === 'running') {
      const done =
        (total > 0 && arrived >= c.arrivalThreshold * total) || tick >= c.maxSeconds * c.tickRate;
      if (!done) return false;
      this.endTick = tick;
      this.phaseValue = c.autoRestart ? 'observing' : 'complete';
    }
    if (this.phaseValue !== 'observing') return false;
    return tick - this.endTick >= c.observeSeconds * c.tickRate;
  }

  /** Simulated seconds until the automatic restart, or null when none is pending. */
  countdown(tick: number): number | null {
    if (this.phaseValue !== 'observing') return null;
    const c = this.config;
    return Math.max(0, c.observeSeconds - (tick - this.endTick) / c.tickRate);
  }
}
