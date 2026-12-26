/**
 * Player-match lifecycle (app layer):
 *
 *   briefing (paused at tick 0, orders allowed) --start--> running
 *   running <--> tactical pause (the existing 'manual' pause reason)
 *   running --result--> ended (no more ticks or orders; final state kept)
 *
 * Restart returns to briefing.
 */
export type MatchPhase = 'briefing' | 'running' | 'ended';

export class MatchLifecycle {
  private phaseValue: MatchPhase = 'briefing';

  get phase(): MatchPhase {
    return this.phaseValue;
  }

  /** The player started the match (first resume). */
  start(): void {
    if (this.phaseValue === 'briefing') this.phaseValue = 'running';
  }

  /** The simulation decided a result. */
  end(): void {
    this.phaseValue = 'ended';
  }

  reset(): void {
    this.phaseValue = 'briefing';
  }

  /** Whether the simulation may advance (pause reasons are checked separately). */
  get canTick(): boolean {
    return this.phaseValue === 'running';
  }
}
