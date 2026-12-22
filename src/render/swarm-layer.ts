/**
 * Swarm rendering: one Particle per unit in a single ParticleContainer (one
 * draw call), using the procedural swimmer atlas. Reads world state only,
 * never writes it. Animation state (tail phase, beat, curl) lives here.
 *
 * Per frame and unit: interpolated position and heading, advance the tail
 * beat (faster when swimming fast), smooth the turn curl, then select the
 * atlas frame. Only UVs change between frames; vertex data stays static
 * because every frame has the same size and anchor.
 */
import { Particle, ParticleContainer, type Renderer } from 'pixi.js';
import { RENDER, type RenderQuality } from '../config/render';
import { STATE_ABSORBED, type World } from '../sim';
import { frameIndex } from './atlas-layout';
import {
  createSwimState,
  curlIndex,
  phaseIndex,
  seedSwimState,
  stepSwim,
  turnSignal,
} from './swim-anim';
import { capMipLevels, createSwimmerAtlas } from './swimmer-atlas';

/** Off-screen position for hidden particles (absorbed units; fades arrive in 1B.4). */
const HIDDEN = -1e5;

export interface SwarmLayer {
  readonly container: ParticleContainer;
  /**
   * Positions and animates every particle. alpha in [0, 1] interpolates the
   * previous and current tick; dt is real elapsed seconds (0 while paused).
   */
  sync(world: World, alpha: number, dt: number): void;
  /** Re-seeds animation variation (after resetMatch). */
  reset(world: World): void;
  destroy(): void;
}

export function createSwarmLayer(
  world: World,
  quality: RenderQuality,
  renderer?: Renderer,
): SwarmLayer {
  const atlas = createSwimmerAtlas({ quality });
  if (renderer) capMipLevels(renderer, atlas.source, RENDER.atlas.maxMipLevel);
  const { layout, geometry, frames } = atlas;
  const cfg = RENDER.swim;
  const straight = (layout.curls - 1) / 2;

  const scale = (world.config.racer.length * RENDER.swimmer.visualScale) / geometry.length;
  const anchorX = geometry.headCx / layout.cellWidth;
  const anchorY = geometry.cy / layout.cellHeight;

  const anim = createSwimState(world.capacity);
  seedSwimState(anim, world.seed, cfg);
  const current = new Int32Array(world.capacity);

  const container = new ParticleContainer({
    texture: frames[0],
    dynamicProperties: { position: true, rotation: true, uvs: true, vertex: false, color: false },
  });
  container.blendMode = RENDER.swimmer.blendMode;

  const particles: Particle[] = [];
  for (let i = 0; i < world.capacity; i++) {
    const idx = frameIndex(
      layout,
      world.team[i],
      straight,
      phaseIndex(anim.phase[i], layout.phases),
    );
    current[i] = idx;
    const p = new Particle({
      texture: frames[idx],
      anchorX,
      anchorY,
      scaleX: scale,
      scaleY: scale,
      alpha: RENDER.swimmer.alpha,
    });
    particles.push(p);
    container.addParticle(p);
  }

  return {
    container,
    sync(w, alpha, dt) {
      const { prevX, prevY, posX, posY, prevHeadX, prevHeadY, headX, headY } = w;
      for (let i = 0; i < w.capacity; i++) {
        const p = particles[i];
        if (w.state[i] === STATE_ABSORBED || w.alive[i] === 0) {
          p.x = HIDDEN;
          p.y = HIDDEN;
          continue;
        }
        p.x = prevX[i] + (posX[i] - prevX[i]) * alpha;
        p.y = prevY[i] + (posY[i] - prevY[i]) * alpha;
        const hx = prevHeadX[i] + (headX[i] - prevHeadX[i]) * alpha;
        const hy = prevHeadY[i] + (headY[i] - prevHeadY[i]) * alpha;
        p.rotation = Math.atan2(hy, hx);

        const turn = turnSignal(prevHeadX[i], prevHeadY[i], headX[i], headY[i], cfg.fullCurlTurn);
        stepSwim(anim, i, dt, w.speed[i] / w.maxSpeed[i], turn, cfg);
        const idx = frameIndex(
          layout,
          w.team[i],
          curlIndex(anim.curl[i], layout.curls),
          phaseIndex(anim.phase[i], layout.phases),
        );
        if (idx !== current[i]) {
          current[i] = idx;
          p.texture = frames[idx];
        }
      }
    },
    reset(w) {
      seedSwimState(anim, w.seed, cfg);
    },
    destroy() {
      container.destroy({ children: true });
      atlas.destroy();
    },
  };
}
