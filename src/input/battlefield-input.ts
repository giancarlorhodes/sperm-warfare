/**
 * Battlefield pointer input (DOM-free, unit-tested): turns pointer events in
 * canvas CSS px into selection and Move actions on the MatchController, and
 * drives the transient visuals (drag box, order ping).
 *
 * The drag-box count is a live preview of what a release would select. Swimmers
 * keep moving under a stationary pointer, so the frame loop calls refresh()
 * every frame. It recomputes only when what the box covers changed: a new tick
 * or interpolation alpha (swimmers moved), or a new camera transform (scale or
 * offset: guide inset, viewport resize), so the box keeps its screen position
 * but now covers other world points. An unchanged paused drag costs nothing.
 *
 * reset() (match restart or new world) cancels any gesture in progress and
 * clears the transient visuals, so a release from before the restart can
 * never change the fresh match's selection or issue an order in it.
 */
import type { MatchController } from '../app/match-controller';
import { PointerGesture } from './pointer';

/** Transient battlefield visuals the input drives (implemented by the render layers). */
export interface BattlefieldFeedback {
  /**
   * Drag box (screen px; (x1, y1) is the pointer corner) with the live count a
   * release would select (`count`, the total after release) and, for a
   * Shift-additive drag, `added` = newly added unique swimmers (else null).
   * Null hides the box.
   */
  setBox(
    box: {
      x0: number;
      y0: number;
      x1: number;
      y1: number;
      count: number;
      added: number | null;
    } | null,
  ): void;
  ping(x: number, y: number, valid: boolean): void;
  clearPing(): void;
}

export class BattlefieldInput {
  private readonly gesture: PointerGesture;
  /** Stamp of the last preview count: displayed state (tick, alpha) and camera transform. */
  private previewTick = NaN;
  private previewAlpha = NaN;
  private previewScale = NaN;
  private previewOffsetX = NaN;
  private previewOffsetY = NaN;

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
    if (!this.gesture.boxActive) {
      this.feedback.setBox(null);
      return;
    }
    this.preview();
  }

  /**
   * Per frame: re-count the drag box when the displayed swimmers moved
   * (`tick` or `alpha` changed) or the camera transform changed (`scale`,
   * `offsetX`, `offsetY`), even though the pointer did not.
   */
  refresh(tick: number, alpha: number): void {
    if (!this.gesture.active || !this.gesture.boxActive) return;
    const cam = this.controller.camera;
    const scale = cam.scale;
    const offsetX = cam.offsetX;
    const offsetY = cam.offsetY;
    if (
      tick === this.previewTick &&
      alpha === this.previewAlpha &&
      scale === this.previewScale &&
      offsetX === this.previewOffsetX &&
      offsetY === this.previewOffsetY
    ) {
      return;
    }
    this.previewTick = tick;
    this.previewAlpha = alpha;
    this.previewScale = scale;
    this.previewOffsetX = offsetX;
    this.previewOffsetY = offsetY;
    this.preview();
  }

  private preview(): void {
    const b = this.gesture.box;
    const additive = this.gesture.additive;
    const count = this.controller.previewBox(b.x0, b.y0, b.x1, b.y1, additive);
    // Additive: the total after release minus what is already selected (no extra scan).
    const added = additive ? count - this.controller.selection.count : null;
    this.feedback.setBox({ ...b, count, added });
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
    this.previewTick = NaN;
    this.previewAlpha = NaN;
    this.previewScale = NaN;
    this.previewOffsetX = NaN;
    this.previewOffsetY = NaN;
    this.feedback.setBox(null);
  }

  /** Match restart or new world: abort the gesture and clear all transient feedback. */
  reset(): void {
    this.cancel();
    this.feedback.clearPing();
  }
}
