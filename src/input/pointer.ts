/**
 * Pointer gestures on the battlefield (pure state machine, unit-tested).
 *
 * Left button: a press that moves less than dragThresholdPx is a click;
 * otherwise it is a drag box (reported live while dragging). Right button:
 * a move order at the release point. Releases outside the canvas still
 * arrive because the DOM binding uses pointer capture; cancel() (pointercancel
 * or lost capture) aborts with no effect.
 */
export type Gesture =
  | { readonly type: 'click'; readonly x: number; readonly y: number; readonly shift: boolean }
  | {
      readonly type: 'box';
      readonly x0: number;
      readonly y0: number;
      readonly x1: number;
      readonly y1: number;
      readonly shift: boolean;
    }
  | { readonly type: 'order'; readonly x: number; readonly y: number };

export class PointerGesture {
  private button = -1;
  private x0 = 0;
  private y0 = 0;
  private x1 = 0;
  private y1 = 0;
  private dragging = false;
  private shift = false;

  constructor(private readonly threshold: number) {}

  /** True while a left-button drag box is being drawn. */
  get boxActive(): boolean {
    return this.button === 0 && this.dragging;
  }

  /** Current drag box corners (screen px), valid while boxActive. */
  get box(): { x0: number; y0: number; x1: number; y1: number } {
    return { x0: this.x0, y0: this.y0, x1: this.x1, y1: this.y1 };
  }

  /** Shift was held when the gesture started (additive box). */
  get additive(): boolean {
    return this.shift;
  }

  get active(): boolean {
    return this.button >= 0;
  }

  /** Returns true if the press starts a gesture (left or right button). */
  down(button: number, x: number, y: number, shift: boolean): boolean {
    if (this.button >= 0 || (button !== 0 && button !== 2)) return false;
    this.button = button;
    this.x0 = this.x1 = x;
    this.y0 = this.y1 = y;
    this.dragging = false;
    this.shift = shift;
    return true;
  }

  move(x: number, y: number): void {
    if (this.button < 0) return;
    this.x1 = x;
    this.y1 = y;
    if (!this.dragging && Math.hypot(x - this.x0, y - this.y0) >= this.threshold) {
      this.dragging = true;
    }
  }

  up(button: number, x: number, y: number): Gesture | null {
    if (button !== this.button) return null;
    this.move(x, y);
    const g: Gesture | null =
      button === 2
        ? { type: 'order', x, y }
        : this.dragging
          ? { type: 'box', x0: this.x0, y0: this.y0, x1: x, y1: y, shift: this.shift }
          : { type: 'click', x: this.x0, y: this.y0, shift: this.shift };
    this.button = -1;
    this.dragging = false;
    return g;
  }

  cancel(): void {
    this.button = -1;
    this.dragging = false;
  }
}
