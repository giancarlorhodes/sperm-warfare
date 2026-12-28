/**
 * Camera: the ONE screen <-> world transform shared by rendering, selection,
 * move orders and markers. Pure maths (no PixiJS, no DOM), unit-tested.
 *
 * Screen coordinates are CSS pixels relative to the canvas (Pixi autoDensity
 * makes app.screen CSS px; pointer events are converted with the canvas
 * rect), so the device pixel ratio never enters gameplay maths.
 *
 * zoom = 1 fits the whole arena between the HUD insets (Checkpoint A has no
 * interactive zoom or pan yet; Checkpoint B adds them on top of this model).
 */
export class Camera {
  width = 1;
  height = 1;
  insetTop = 0;
  insetBottom = 0;
  /** Screen space reserved on the left (a docked panel); 0 when the panel fits beside the arena. */
  insetLeft = 0;
  zoom = 1;
  centerX: number;
  centerY: number;

  constructor(
    readonly worldWidth: number,
    readonly worldHeight: number,
    readonly fitMargin: number,
  ) {
    this.centerX = worldWidth / 2;
    this.centerY = worldHeight / 2;
  }

  setViewport(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
  }

  setInsets(top: number, bottom: number): void {
    this.insetTop = top;
    this.insetBottom = bottom;
  }

  setLeftInset(left: number): void {
    this.insetLeft = Math.max(0, left);
  }

  /** Visible band between the HUD insets (the insets are capped so the arena never vanishes). */
  private band(): { top: number; avail: number } {
    const top = Math.min(this.insetTop, this.height * 0.4);
    const bottom = Math.min(this.insetBottom, this.height * 0.3);
    return { top, avail: Math.max(1, this.height - top - bottom) };
  }

  /** Visible horizontal band right of the left inset (capped at 45% of the width). */
  private hband(): { left: number; availW: number } {
    const left = Math.min(this.insetLeft, this.width * 0.45);
    return { left, availW: Math.max(1, this.width - left) };
  }

  /** Scale at which the whole arena fits (zoom 1). */
  get fitScale(): number {
    const { avail } = this.band();
    const { availW } = this.hband();
    return Math.min(availW / this.worldWidth, avail / this.worldHeight) * this.fitMargin;
  }

  /** CSS px per world unit. */
  get scale(): number {
    return this.fitScale * this.zoom;
  }

  /** Screen position of world (0, 0). */
  get offsetX(): number {
    const { left, availW } = this.hband();
    return left + availW / 2 - this.centerX * this.scale;
  }

  get offsetY(): number {
    const { top, avail } = this.band();
    return top + avail / 2 - this.centerY * this.scale;
  }

  worldToScreenX(x: number): number {
    return this.offsetX + x * this.scale;
  }

  worldToScreenY(y: number): number {
    return this.offsetY + y * this.scale;
  }

  screenToWorldX(sx: number): number {
    return (sx - this.offsetX) / this.scale;
  }

  screenToWorldY(sy: number): number {
    return (sy - this.offsetY) / this.scale;
  }

  /** Back to the whole-arena fit. */
  reset(): void {
    this.zoom = 1;
    this.centerX = this.worldWidth / 2;
    this.centerY = this.worldHeight / 2;
  }
}

/**
 * Left inset needed so a panel docked at the left edge (right edge at
 * `panelRight` CSS px) does not cover the arena: 0 when the arena, fitted
 * without any side inset, already starts at least `gap` px right of the
 * panel; otherwise the panel's right edge plus the gap. Pure, so the layout
 * rule is unit-tested; the camera stays the single source of the transform.
 */
export function leftInsetFor(
  camera: Camera,
  panelRight: number,
  gap: number,
  top = camera.insetTop,
  bottom = camera.insetBottom,
): number {
  if (panelRight <= 0) return 0;
  const probe = new Camera(camera.worldWidth, camera.worldHeight, camera.fitMargin);
  probe.setViewport(camera.width, camera.height);
  probe.setInsets(top, bottom);
  probe.zoom = camera.zoom;
  probe.centerX = camera.centerX;
  probe.centerY = camera.centerY;
  const arenaLeft = probe.worldToScreenX(0);
  return arenaLeft >= panelRight + gap ? 0 : panelRight + gap;
}
