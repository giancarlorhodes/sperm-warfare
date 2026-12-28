import { Application, Container } from 'pixi.js';
import { ARENA } from '../config/arena';
import { RENDER } from '../config/render';
import { Camera } from './camera';

export interface GameRenderer {
  readonly app: Application;
  /** World-space root, positioned by the camera. */
  readonly world: Container;
  /** The shared screen <-> world transform (CSS px). */
  readonly camera: Camera;
  /**
   * Screen space (CSS px) reserved by the HUD at the top and bottom. The arena
   * is fitted into the remaining area so the HUD does not cover it.
   */
  setInsets(top: number, bottom: number, left?: number): void;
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

  const camera = new Camera(ARENA.width, ARENA.height, RENDER.arenaFitMargin);
  const apply = (): void => {
    // app.screen is in CSS px (autoDensity), the same space as pointer events.
    camera.setViewport(app.screen.width, app.screen.height);
    world.scale.set(camera.scale);
    world.position.set(camera.offsetX, camera.offsetY);
  };
  apply();
  app.renderer.on('resize', apply);

  return {
    app,
    world,
    camera,
    setInsets(top, bottom, left = 0) {
      if (top === camera.insetTop && bottom === camera.insetBottom && left === camera.insetLeft)
        return;
      camera.setInsets(top, bottom);
      camera.setLeftInset(left);
      apply();
    },
    destroy() {
      app.renderer.off('resize', apply);
      app.destroy({ removeView: true }, { children: true, texture: true });
    },
  };
}
