/**
 * Selection feedback (render only; reads the world and the selection).
 *
 * - Rings: one ParticleContainer with one baked ring texture (a single draw
 *   call). One particle per unit is created once; only marked units are
 *   positioned, the rest stay parked off-screen. Rings keep a constant screen
 *   size, scaled by the preset display scale. Selected swimmers get a white
 *   ring (dark outline, green halo) whose size and alpha depend on the
 *   selection size (ringTier); unselected swimmers following a player Move
 *   order get a small faint cyan pip (markerKind).
 * - Drag box (Phase 1C.1A.2): one Graphics in screen space (dark edge, white
 *   outer border, green inner border, light fill, corner brackets) and a live
 *   "N selected" badge (Graphics background + one Text) clamped to the safe
 *   area. Both are redrawn only when the box, the text or the safe area change.
 */
import { Container, Graphics, Particle, ParticleContainer, Text, Texture } from 'pixi.js';
import { MARKERS } from '../config/input';
import type { World } from '../sim';
import type { Selection } from '../input/selection';
import type { Camera } from './camera';
import {
  badgePlacement,
  badgeText,
  MARK_NONE,
  MARK_SELECTED,
  markerKind,
  ringRadiusPx,
  ringTier,
  type ScreenRect,
} from './selection-style';

const HIDDEN = -1e5;
const TEX = 64;
/** Ring radius inside the texture (px); the particle scale maps it to a screen radius. */
const TEX_RING_R = TEX / 2 - 9;

function ringTexture(): Texture {
  const c = document.createElement('canvas');
  c.width = c.height = TEX;
  const g = c.getContext('2d')!;
  const mid = TEX / 2;
  const ring = (style: string, width: number): void => {
    g.strokeStyle = style;
    g.lineWidth = width;
    g.beginPath();
    g.arc(mid, mid, TEX_RING_R, 0, Math.PI * 2);
    g.stroke();
  };
  // Thin green halo, a dark outline for contrast on the egg and tissue, then a
  // crisp white ring on top (thin layers, so dense groups stay dotted).
  ring(MARKERS.ring.halo, 9);
  ring(MARKERS.ring.outline, 6.5);
  ring(MARKERS.ring.white, 3.5);
  return Texture.from(c);
}

export interface DragBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Swimmers selected after a release now (the total). */
  count: number;
  /** Shift-additive drag: newly added unique swimmers; null for a plain drag. */
  added: number | null;
}

export interface SelectionLayer {
  /** World-space rings (add under the world container, above the swarm). */
  readonly rings: ParticleContainer;
  /** Screen-space overlay (drag box); add to the stage, not the world. */
  readonly screen: Container;
  /** `team`: the player's team (pips mark its swimmers under a Move order). */
  sync(world: World, selection: Selection, alpha: number, camera: Camera, team: number): void;
  /** Shows the drag box (screen px) with its live count, or hides it (null). */
  setBox(box: DragBox | null): void;
  /** Screen area the badge must stay inside (viewport minus HUD bars and the open guide). */
  setSafeArea(rect: ScreenRect): void;
  destroy(): void;
}

/** `displayScale`: the preset's render-only sprite scale (rings grow with it). */
export function createSelectionLayer(capacity: number, displayScale = 1): SelectionLayer {
  const texture = ringTexture();
  const rings = new ParticleContainer({
    texture,
    dynamicProperties: { position: true, vertex: true, color: true, rotation: false, uvs: false },
  });
  const particles: Particle[] = [];
  for (let i = 0; i < capacity; i++) {
    const p = new Particle({ texture, anchorX: 0.5, anchorY: 0.5, x: HIDDEN, y: HIDDEN });
    particles.push(p);
    rings.addParticle(p);
  }
  /** Marker currently shown per unit (MARK_*), so unchanged particles are not rewritten. */
  const shown = new Uint8Array(capacity);
  const screen = new Container();
  const boxG = new Graphics();
  const badgeG = new Graphics();
  const B = MARKERS.badge;
  const label = new Text({
    text: '',
    style: {
      fontFamily: 'system-ui, sans-serif',
      fontSize: B.textSizePx,
      fontWeight: '600',
      fill: B.textColor,
    },
  });
  label.visible = false;
  badgeG.visible = false;
  screen.addChild(boxG, badgeG, label);
  let lastBox = '';
  let lastBadge = '';
  let lastText = '';
  let safe: ScreenRect = { x0: 0, y0: 0, x1: 1e6, y1: 1e6 };

  const drawBox = (box: DragBox): void => {
    const b = MARKERS.box;
    const x = Math.min(box.x0, box.x1);
    const y = Math.min(box.y0, box.y1);
    const w = Math.abs(box.x1 - box.x0);
    const h = Math.abs(box.y1 - box.y0);
    // Outer white border centred on the box edge; dark edge just outside it;
    // green inner border just inside it.
    const oe = b.outerWidthPx / 2 + b.edgeWidthPx / 2;
    const oi = b.outerWidthPx / 2 + b.innerWidthPx / 2;
    boxG
      .rect(x, y, w, h)
      .fill({ color: b.fill, alpha: b.fillAlpha })
      .rect(x - oe, y - oe, w + 2 * oe, h + 2 * oe)
      .stroke({ color: b.edge, alpha: b.edgeAlpha, width: b.edgeWidthPx })
      .rect(x, y, w, h)
      .stroke({ color: b.outer, alpha: b.outerAlpha, width: b.outerWidthPx });
    if (w > 2 * oi && h > 2 * oi) {
      boxG
        .rect(x + oi, y + oi, w - 2 * oi, h - 2 * oi)
        .stroke({ color: b.inner, alpha: b.innerAlpha, width: b.innerWidthPx });
    }
    // Corner brackets (capped for small boxes).
    const L = Math.min(b.bracketPx, w / 2, h / 2);
    if (L > 1) {
      const o = b.outerWidthPx / 2 + b.edgeWidthPx + b.bracketWidthPx / 2;
      const X0 = x - o;
      const Y0 = y - o;
      const X1 = x + w + o;
      const Y1 = y + h + o;
      boxG
        .moveTo(X0, Y0 + L)
        .lineTo(X0, Y0)
        .lineTo(X0 + L, Y0)
        .moveTo(X1 - L, Y0)
        .lineTo(X1, Y0)
        .lineTo(X1, Y0 + L)
        .moveTo(X1, Y1 - L)
        .lineTo(X1, Y1)
        .lineTo(X1 - L, Y1)
        .moveTo(X0 + L, Y1)
        .lineTo(X0, Y1)
        .lineTo(X0, Y1 - L)
        .stroke({ color: b.inner, alpha: 1, width: b.bracketWidthPx });
    }
  };

  const drawBadge = (box: DragBox): void => {
    const w = label.width + 2 * B.padXPx;
    const h = label.height + 2 * B.padYPx;
    const p = badgePlacement(box, w, h, safe, B.gapPx, B.marginPx);
    const key = `${p.x},${p.y},${w},${h}`;
    if (key === lastBadge) return;
    lastBadge = key;
    badgeG
      .clear()
      .roundRect(p.x, p.y, w, h, B.radiusPx)
      .fill({ color: B.background, alpha: B.backgroundAlpha })
      .stroke({ color: B.outline, alpha: B.outlineAlpha, width: B.outlineWidthPx });
    label.x = p.x + B.padXPx;
    label.y = p.y + B.padYPx;
  };

  return {
    rings,
    screen,
    sync(world, selection, alpha, camera, team) {
      const tier = ringTier(selection.count);
      const selScale = ringRadiusPx(tier, displayScale) / TEX_RING_R / camera.scale;
      const pipScale = MARKERS.orderPip.radiusPx / TEX_RING_R / camera.scale;
      const order = world.orders.order;
      const anyOrders = world.orders.activeMoves[team] > 0;
      const n = Math.min(capacity, world.capacity);
      for (let i = 0; i < n; i++) {
        const p = particles[i];
        const selected = selection.mask[i] === 1;
        const kind =
          selected || (anyOrders && world.team[i] === team && world.alive[i] === 1)
            ? markerKind(selected, order[i])
            : MARK_NONE;
        if (kind === MARK_NONE) {
          if (shown[i] !== MARK_NONE) {
            p.x = HIDDEN;
            p.y = HIDDEN;
            shown[i] = MARK_NONE;
          }
          continue;
        }
        p.x = world.prevX[i] + (world.posX[i] - world.prevX[i]) * alpha;
        p.y = world.prevY[i] + (world.posY[i] - world.prevY[i]) * alpha;
        const s = kind === MARK_SELECTED ? selScale : pipScale;
        if (p.scaleX !== s) {
          p.scaleX = s;
          p.scaleY = s;
        }
        const a = kind === MARK_SELECTED ? tier.alpha : MARKERS.orderPip.alpha;
        const tint = kind === MARK_SELECTED ? tier.tint : MARKERS.orderPip.tint;
        if (p.alpha !== a) p.alpha = a;
        if (p.tint !== tint) p.tint = tint;
        shown[i] = kind;
      }
    },
    setBox(box) {
      const key = box ? `${box.x0},${box.y0},${box.x1},${box.y1}` : '';
      const boxChanged = key !== lastBox;
      if (boxChanged) {
        lastBox = key;
        boxG.clear();
        if (box) drawBox(box);
      }
      label.visible = box !== null;
      badgeG.visible = box !== null;
      if (!box) {
        lastBadge = '';
        return;
      }
      const text = badgeText(box.count, box.added);
      const textChanged = text !== lastText;
      if (textChanged) {
        lastText = text;
        label.text = text;
      }
      if (boxChanged || textChanged || lastBadge === '') drawBadge(box);
    },
    setSafeArea(rect) {
      safe = { ...rect };
      lastBadge = '';
      lastBox = '';
    },
    destroy() {
      rings.destroy({ children: true });
      screen.destroy({ children: true });
      texture.destroy(true);
    },
  };
}
