/**
 * Pause reasons. The simulation runs only when no reason is active, so a
 * hidden tab never overrides the user's manual pause, and closing the
 * settings panel never resumes a match the user had paused.
 *
 * Phase 1C keeps this as is: orders can be issued while 'manual' is active.
 */
export type PauseReason = 'manual' | 'hidden' | 'settings';

export class PauseState {
  private readonly reasons = new Set<PauseReason>();

  get paused(): boolean {
    return this.reasons.size > 0;
  }

  /** The user's own pause preference (independent of tab visibility and panels). */
  get manual(): boolean {
    return this.reasons.has('manual');
  }

  has(reason: PauseReason): boolean {
    return this.reasons.has(reason);
  }

  /** Sets or clears a reason. Returns true if the overall paused state changed. */
  set(reason: PauseReason, active: boolean): boolean {
    const before = this.paused;
    if (active) this.reasons.add(reason);
    else this.reasons.delete(reason);
    return before !== this.paused;
  }

  toggleManual(): boolean {
    return this.set('manual', !this.manual);
  }
}
