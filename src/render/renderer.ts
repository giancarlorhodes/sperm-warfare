import { Application, Container } from 'pixi.js';
import { ARENA } from '../config/arena';
import { RENDER } from '../config/render';

export interface GameRenderer {
  readonly app: Application;
  /** World-space root, fitted to the screen. Phase 1C replaces the fixed fit with a camera. */
  readonly world: Container;
  destroy(): void;
}

export async function createRenderer(container: HTMLElement): Promise<GameRenderer> {
  const app = new Application();
  await app.init({
    preference: 'webgl', // explicit: do not auto-select WebGPU
    background: RENDER.clearColor,
    resizeTo: container,
    antialias: false,
    autoDensity: true,
    resolution: Math.min(window.devicePixelRatio || 1, RENDER.maxResolution),
    powerPreference: 'high-performance',
  });
  container.appendChild(app.canvas);

  const world = new Container();
  app.stage.addChild(world);

  // Fit the whole arena to the window, preserving its aspect ratio.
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
