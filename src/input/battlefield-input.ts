/**
 * Battlefield pointer input (DOM-free, unit-tested): turns pointer events in
 * canvas CSS px into selection and Move actions on the MatchController, and
 * drives the transient visuals (drag box, order ping).
 *
 * reset() (match restart or new world) cancels any gesture in progress and
 * clears the transient visuals, so a release from before the restart can
 * never change the fresh match's selection or issue an order in it.
 */
import type { MatchController } from '../app/match-controller';
import { PointerGesture } from './pointer';

/** Transient battlefield visuals the input drives (implemented by the render layers). */
export interface BattlefieldFeedback {
  setBox(box: { x0: number; y0: number; x1: number; y1: number } | null): void;
  ping(x: number, y: number, valid: boolean): void;
  clearPing(): void;
}

export class BattlefieldInput {
  private readonly gesture: PointerGesture;

  constructor(
    private readonly controller: MatchController,
    private readonly feedback: BattlefieldFeedback,
    dragThresholdPx: number,
  ) {
    this.gesture = new PointerGesture(dragThresholdPx);
  }

  get active(): boolean {
    return this.gesture.active;
  }

  /** Returns true if the press starts a gesture (the caller then captures the pointer). */
  down(button: number, x: number, y: number, shift: boolean): boolean {
    return this.gesture.down(button, x, y, shift);
  }

  move(x: number, y: number): void {
    if (!this.gesture.active) return;
    this.gesture.move(x, y);
    this.feedback.setBox(this.gesture.boxActive ? this.gesture.box : null);
  }

  /** Returns true if the release changed the selection or issued an order. */
  up(button: number, x: number, y: number): boolean {
    if (!this.gesture.active) return false;
    const g = this.gesture.up(button, x, y);
    this.feedback.setBox(null);
    if (!g) return false;
    if (g.type === 'click') this.controller.click(g.x, g.y, g.shift);
    else if (g.type === 'box') this.controller.box(g.x0, g.y0, g.x1, g.y1, g.shift);
    else {
      const fb = this.controller.move(g.x, g.y);
      if (fb.status !== 'none') this.feedback.ping(fb.x, fb.y, fb.status !== 'invalid');
    }
    return true;
  }

  /** pointercancel / lost capture: abort with no effect. */
  cancel(): void {
    this.gesture.cancel();
    this.feedback.setBox(null);
  }

  /** Match restart or new world: abort the gesture and clear all transient feedback. */
  reset(): void {
    this.cancel();
    this.feedback.clearPing();
  }
}
