/**
 * Selection feedback (render only; reads the world and the selection).
 *
 * - Rings: one ParticleContainer with one baked ring texture (a single draw
 *   call). One particle per unit is created once; only selected units are
 *   positioned, the rest stay parked off-screen. Rings keep a constant screen
 *   size; large selections use smaller, fainter rings to limit clutter.
 * - Drag box: one Graphics in screen space, redrawn only when the box changes.
 */
import { Container, Graphics, Particle, ParticleContainer, Texture } from 'pixi.js';
import { MARKERS } from '../config/input';
import type { World } from '../sim';
import type { Selection } from '../input/selection';
import type { Camera } from './camera';

const HIDDEN = -1e5;
const TEX = 32;

function ringTexture(): Texture {
  const c = document.createElement('canvas');
  c.width = c.height = TEX;
  const g = c.getContext('2d')!;
  const mid = TEX / 2;
  // Soft cyan halo for contrast on dark water, then a crisp white ring on top.
  g.strokeStyle = 'rgba(57, 230, 255, 0.55)';
  g.lineWidth = 5;
  g.beginPath();
  g.arc(mid, mid, mid - 5, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = 'rgba(255, 255, 255, 1)';
  g.lineWidth = 2;
  g.beginPath();
  g.arc(mid, mid, mid - 5, 0, Math.PI * 2);
  g.stroke();
  return Texture.from(c);
}

export interface SelectionLayer {
  /** World-space rings (add under the world container, above the swarm). */
  readonly rings: ParticleContainer;
  /** Screen-space overlay (drag box); add to the stage, not the world. */
  readonly screen: Container;
  sync(world: World, selection: Selection, alpha: number, camera: Camera): void;
  /** Shows the drag box (screen px) or hides it (null). */
  setBox(box: { x0: number; y0: number; x1: number; y1: number } | null): void;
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
  const shown = new Uint8Array(capacity);
  const screen = new Container();
  const boxG = new Graphics();
  screen.addChild(boxG);
  let lastBox = '';

  return {
    rings,
    screen,
    sync(world, selection, alpha, camera) {
      const large = selection.count > MARKERS.largeSelection;
      const px = MARKERS.ringRadiusPx * 2 * (large ? MARKERS.ringScaleLarge : 1);
      const s = px / (TEX - 10) / camera.scale;
      const a = large ? MARKERS.ringAlphaLarge : MARKERS.ringAlpha;
      const n = Math.min(capacity, world.capacity);
      for (let i = 0; i < n; i++) {
        const p = particles[i];
        if (selection.mask[i] === 1) {
          p.x = world.prevX[i] + (world.posX[i] - world.prevX[i]) * alpha;
          p.y = world.prevY[i] + (world.posY[i] - world.prevY[i]) * alpha;
          if (p.scaleX !== s) {
            p.scaleX = s;
            p.scaleY = s;
          }
          if (p.alpha !== a) p.alpha = a;
          shown[i] = 1;
        } else if (shown[i] === 1) {
          p.x = HIDDEN;
          p.y = HIDDEN;
          shown[i] = 0;
        }
      }
    },
    setBox(box) {
      const key = box ? `${box.x0},${box.y0},${box.x1},${box.y1}` : '';
      if (key === lastBox) return;
      lastBox = key;
      boxG.clear();
      if (!box) return;
      const x = Math.min(box.x0, box.x1);
      const y = Math.min(box.y0, box.y1);
      const w = Math.abs(box.x1 - box.x0);
      const h = Math.abs(box.y1 - box.y0);
      boxG
        .rect(x, y, w, h)
        .fill({ color: MARKERS.boxFill, alpha: MARKERS.boxFillAlpha })
        .stroke({ color: MARKERS.boxLine, alpha: MARKERS.boxLineAlpha, width: 1 });
    },
    destroy() {
      rings.destroy({ children: true });
      screen.destroy({ children: true });
      texture.destroy(true);
    },
  };
}
