import { Application, Container } from 'pixi.js';
import { ARENA } from '../config/arena';
import { RENDER } from '../config/render';

export interface GameRenderer {
  readonly app: Application;
  /** World-space root, fitted to the screen. Phase 1C replaces the fixed fit with a camera. */
  readonly world: Container;
  /**
   * Screen space (CSS px) reserved by the HUD at the top and bottom. The arena
   * is fitted into the remaining area so the HUD never covers it.
   */
  setInsets(top: number, bottom: number): void;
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

  // Fit the whole arena to the window between the HUD insets, preserving its aspect ratio.
  let insetTop = 0;
  let insetBottom = 0;
  const fit = (): void => {
    const { width, height } = app.screen;
    const top = Math.min(insetTop, height * 0.4);
    const bottom = Math.min(insetBottom, height * 0.3);
    const avail = Math.max(1, height - top - bottom);
    const scale = Math.min(width / ARENA.width, avail / ARENA.height) * RENDER.arenaFitMargin;
    world.scale.set(scale);
    world.position.set((width - ARENA.width * scale) / 2, top + (avail - ARENA.height * scale) / 2);
  };
  fit();
  app.renderer.on('resize', fit);

  return {
    app,
    world,
    setInsets(top, bottom) {
      if (top === insetTop && bottom === insetBottom) return;
      insetTop = top;
      insetBottom = bottom;
      fit();
    },
    destroy() {
      app.renderer.off('resize', fit);
      app.destroy({ removeView: true }, { children: true, texture: true });
    },
  };
}
