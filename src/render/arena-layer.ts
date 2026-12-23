/**
 * Static battlefield: baked background, organic obstacle tissue and optional
 * lane guides. The obstacle's visible edge is the collision boundary (see
 * obstacle-art.ts), so what you see is what blocks movement.
 */
import { Container, Graphics, Sprite, type Texture } from 'pixi.js';
import { RENDER, type RenderQuality } from '../config/render';
import type { Arena } from '../sim';
import { createObstacleLayer } from './obstacle-art';
import { canvasTexture, hashUnit } from './textures';

export interface ArenaLayer {
  readonly container: Container;
  update(t: number): void;
  /** Shows or hides the navigation lane guides (debug aid). */
  setLanesVisible(visible: boolean): void;
  destroy(): void;
}

const TAU = Math.PI * 2;

export function createArenaLayer(
  arena: Arena,
  quality: RenderQuality,
  filletRadius: number,
): ArenaLayer {
  const container = new Container();
  const bgTexture = createBackgroundTexture(arena);
  const bg = new Sprite(bgTexture);
  bg.width = arena.width;
  bg.height = arena.height;
  const border = new Graphics()
    .rect(0, 0, arena.width, arena.height)
    .stroke({ width: 6, color: RENDER.arenaBorderColor, alpha: RENDER.arenaBorderAlpha });
  const obstacles = createObstacleLayer(arena, quality, filletRadius);
  container.addChild(bg, border, obstacles.container);
  const lanes = createLaneGuides(arena);
  lanes.visible = RENDER.debug.showLanes;
  container.addChild(lanes);
  return {
    container,
    update(t) {
      obstacles.update(t);
    },
    setLanesVisible(visible) {
      lanes.visible = visible;
    },
    destroy() {
      obstacles.destroy();
      container.destroy({ children: true });
      bgTexture.destroy(true);
    },
  };
}

/** Deep navy gradient, faint mottling and low-contrast cell outlines, baked once. */
function createBackgroundTexture(arena: Arena): Texture {
  const b = RENDER.background;
  const ppu = b.pixelsPerUnit;
  return canvasTexture(arena.width * ppu, arena.height * ppu, (ctx) => {
    ctx.scale(ppu, ppu);
    const W = arena.width;
    const H = arena.height;
    const g = ctx.createRadialGradient(W / 2, H * 0.42, 0, W / 2, H * 0.42, Math.hypot(W, H) * 0.6);
    g.addColorStop(0, b.inner);
    g.addColorStop(1, b.outer);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    for (let k = 0; k < b.mottles; k++) {
      const x = hashUnit(51, k) * W;
      const y = hashUnit(52, k) * H;
      const r = 120 + 360 * hashUnit(53, k);
      const m = ctx.createRadialGradient(x, y, 0, x, y, r);
      m.addColorStop(0, b.mottleColor);
      m.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = m;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    ctx.strokeStyle = b.ringColor;
    ctx.lineWidth = 3;
    for (let k = 0; k < b.rings; k++) {
      const x = hashUnit(54, k) * W;
      const y = hashUnit(55, k) * H;
      const r = 40 + 130 * hashUnit(56, k);
      ctx.beginPath();
      ctx.ellipse(x, y, r, r * (0.7 + 0.3 * hashUnit(57, k)), hashUnit(58, k) * TAU, 0, TAU);
      ctx.stroke();
    }
  });
}

function createLaneGuides(arena: Arena): Graphics {
  const g = new Graphics();
  arena.lanes.forEach((lanes, team) => {
    for (const lane of lanes) {
      const s = arena.spawn[team];
      g.moveTo((s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2);
      for (const wp of lane) g.lineTo(wp.x, wp.y);
      g.stroke({ width: 4, color: RENDER.teamColors[team], alpha: RENDER.debug.laneAlpha });
      for (const wp of lane) {
        if (wp.halfWidth > 0) g.circle(wp.x, wp.y, wp.halfWidth);
      }
      g.stroke({ width: 2, color: RENDER.teamColors[team], alpha: RENDER.debug.laneAlpha * 0.5 });
    }
  });
  return g;
}
