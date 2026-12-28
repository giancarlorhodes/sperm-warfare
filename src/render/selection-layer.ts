/**
 * Selection feedback (render only; reads the world and the selection).
 *
 * - Rings: one ParticleContainer with one baked ring texture (a single draw
 *   call). One particle per unit is created once; only marked units are
 *   positioned, the rest stay parked off-screen. Rings keep a constant screen
 *   size. Selected swimmers get a white ring whose size and alpha depend on
 *   the selection size (ringTier); unselected swimmers following a player
 *   Move order get a small faint cyan pip (markerKind).
 * - Drag box: one Graphics in screen space (2 px bright border, thin dark
 *   outer edge, very light fill) plus one Text with the live count, both
 *   redrawn only when the box or the count changes.
 */
import { Container, Graphics, Particle, ParticleContainer, Text, Texture } from 'pixi.js';
import { MARKERS } from '../config/input';
import type { World } from '../sim';
import type { Selection } from '../input/selection';
import type { Camera } from './camera';
import { MARK_NONE, MARK_SELECTED, markerKind, ringTier } from './selection-style';

const HIDDEN = -1e5;
const TEX = 32;
/** Ring radius inside the texture (px); the particle scale maps it to a screen radius. */
const TEX_RING_R = TEX / 2 - 5;

function ringTexture(): Texture {
  const c = document.createElement('canvas');
  c.width = c.height = TEX;
  const g = c.getContext('2d')!;
  const mid = TEX / 2;
  // Thin cyan halo for contrast on dark water (thin so dense groups stay
  // dotted rather than merging into a glow), then a crisp white ring on top.
  g.strokeStyle = 'rgba(57, 230, 255, 0.35)';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(mid, mid, TEX_RING_R, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = 'rgba(255, 255, 255, 1)';
  g.lineWidth = 2;
  g.beginPath();
  g.arc(mid, mid, TEX_RING_R, 0, Math.PI * 2);
  g.stroke();
  return Texture.from(c);
}

export interface DragBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Swimmers a release would select now. */
  count: number;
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
  destroy(): void;
}

export function createSelectionLayer(capacity: number): SelectionLayer {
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
  const label = new Text({
    text: '',
    style: {
      fontFamily: 'system-ui, sans-serif',
      fontSize: MARKERS.box.labelSizePx,
      fontWeight: '600',
      fill: MARKERS.box.labelColor,
      stroke: { color: MARKERS.box.edge, width: 3 },
    },
  });
  label.visible = false;
  screen.addChild(boxG, label);
  let lastBox = '';
  let lastCount = -1;

  return {
    rings,
    screen,
    sync(world, selection, alpha, camera, team) {
      const tier = ringTier(selection.count);
      const selScale = tier.radiusPx / TEX_RING_R / camera.scale;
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
      if (key !== lastBox) {
        lastBox = key;
        boxG.clear();
        if (box) {
          const b = MARKERS.box;
          const x = Math.min(box.x0, box.x1);
          const y = Math.min(box.y0, box.y1);
          const w = Math.abs(box.x1 - box.x0);
          const h = Math.abs(box.y1 - box.y0);
          const o = b.lineWidthPx / 2 + b.edgeWidthPx / 2;
          boxG
            .rect(x, y, w, h)
            .fill({ color: b.fill, alpha: b.fillAlpha })
            .rect(x - o, y - o, w + 2 * o, h + 2 * o)
            .stroke({ color: b.edge, alpha: b.edgeAlpha, width: b.edgeWidthPx })
            .rect(x, y, w, h)
            .stroke({ color: b.line, alpha: b.lineAlpha, width: b.lineWidthPx });
          label.x = Math.max(box.x0, box.x1) + 6;
          label.y = Math.max(box.y0, box.y1) + 2;
        }
      }
      label.visible = box !== null;
      const count = box ? box.count : -1;
      if (count !== lastCount) {
        lastCount = count;
        if (box) label.text = String(count);
      }
    },
    destroy() {
      rings.destroy({ children: true });
      screen.destroy({ children: true });
      texture.destroy(true);
    },
  };
}
