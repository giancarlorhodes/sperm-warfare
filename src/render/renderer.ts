import { Application, Container, Graphics, Sprite, Texture } from 'pixi.js';
import { ARENA } from '../config/arena';
import { RENDER } from '../config/render';

export interface GameRenderer {
  readonly app: Application;
  /** World-space root. Phase 1C replaces the fixed fit with a camera. */
  readonly world: Container;
  destroy(): void;
}

/** Soft radial glow drawn once to a canvas; no runtime post-processing. */
function createVignetteTexture(): Texture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, RENDER.vignetteColor);
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  return Texture.from(canvas);
}

export async function createRenderer(container: HTMLElement): Promise<GameRenderer> {
  const app = new Application();
  await app.init({
    preference: 'webgl', // explicit: do not auto-select WebGPU
    background: RENDER.background,
    resizeTo: container,
    antialias: false,
    autoDensity: true,
    resolution: Math.min(window.devicePixelRatio || 1, RENDER.maxResolution),
    powerPreference: 'high-performance',
  });
  container.appendChild(app.canvas);

  const world = new Container();
  app.stage.addChild(world);

  const glow = new Sprite(createVignetteTexture());
  glow.anchor.set(0.5);
  glow.position.set(ARENA.width / 2, ARENA.height / 2);
  glow.width = ARENA.width * 1.4;
  glow.height = ARENA.height * 1.4;

  const bounds = new Graphics()
    .rect(0, 0, ARENA.width, ARENA.height)
    .fill({ color: RENDER.arenaFillColor, alpha: 0.6 })
    .stroke({ width: 6, color: RENDER.arenaBorderColor, alpha: 0.8 });

  world.addChild(bounds, glow);

  const fit = (): void => {
    const { width, height } = app.screen;
    const scale = Math.min(width / ARENA.width, height / ARENA.height) * RENDER.arenaFitMargin;
    world.scale.set(scale);
    world.position.set((width - ARENA.width * scale) / 2, (height - ARENA.height * scale) / 2);
  };
  fit();
  app.renderer.on('resize', fit);

  return {
    app,
    world,
    destroy() {
      app.renderer.off('resize', fit);
      app.destroy({ removeView: true }, { children: true, texture: true });
    },
  };
}
