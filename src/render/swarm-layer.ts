/**
 * Swarm rendering: one Particle per unit in a single ParticleContainer (one
 * draw call), using the procedural swimmer atlas. Reads world state only,
 * never writes it. Animation state (tail phase, beat, curl) lives here.
 *
 * Per frame and unit: interpolated position and heading, advance the tail
 * beat (faster when swimming fast), smooth the turn curl, then select the
 * atlas frame. Only UVs change between frames; vertex data stays static
 * because every frame has the same size and anchor.
 *
 * Orbiting units render like swimmers (the simulation moves them). Absorbed
 * units drift towards the egg centre and fade out over RENDER.absorb.fadeSeconds
 * of simulated time, then are hidden.
 *
 * The atlas is owned by the caller, so a population change rebuilds only the
 * particles, not the atlas.
 */
import { Particle, ParticleContainer } from 'pixi.js';
import { RENDER } from '../config/render';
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
import type { SwimmerAtlas } from './swimmer-atlas';

/** Off-screen position for hidden particles (absorbed units after their fade). */
const HIDDEN = -1e5;

export interface SwarmLayer {
  readonly container: ParticleContainer;
  /** Number of particles (one per unit; constant for the layer's lifetime). */
  readonly particleCount: number;
  /**
   * Positions and animates every particle. alpha in [0, 1] interpolates the
   * previous and current tick; dt is elapsed simulated seconds (0 while paused).
   */
  sync(world: World, alpha: number, dt: number): void;
  /** Re-seeds animation variation and clears fades (after resetMatch). */
  reset(world: World): void;
  /** Destroys the particles. The atlas is not destroyed (caller-owned). */
  destroy(): void;
}

/** `displayScale`: extra sprite scale (rendering only; e.g. RENDER.presetDisplayScale). */
export function createSwarmLayer(world: World, atlas: SwimmerAtlas, displayScale = 1): SwarmLayer {
  const { layout, geometry, frames } = atlas;
  const cfg = RENDER.swim;
  const straight = (layout.curls - 1) / 2;
  const baseAlpha = RENDER.swimmer.alpha;
  const fadeTicks = RENDER.absorb.fadeSeconds * world.config.sim.tickRate;
  const pull = RENDER.absorb.pull;

  const scale =
    (world.config.racer.length * RENDER.swimmer.visualScale * displayScale) / geometry.length;
  const anchorX = geometry.headCx / layout.cellWidth;
  const anchorY = geometry.cy / layout.cellHeight;

  const anim = createSwimState(world.capacity);
  seedSwimState(anim, world.seed, cfg);
  const current = new Int32Array(world.capacity);

  const container = new ParticleContainer({
    texture: frames[0],
    // color is dynamic for the absorption fade (per-particle alpha).
    dynamicProperties: { position: true, rotation: true, uvs: true, vertex: false, color: true },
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
      alpha: baseAlpha,
    });
    particles.push(p);
    container.addParticle(p);
  }

  return {
    container,
    particleCount: particles.length,
    sync(w, alpha, dt) {
      const { prevX, prevY, posX, posY, prevHeadX, prevHeadY, headX, headY } = w;
      const eggX = w.arena.eggX;
      const eggY = w.arena.eggY;
      // Simulated time currently on screen, in ticks (interpolating tick-1 -> tick).
      const shown = w.tick - 1 + alpha;
      for (let i = 0; i < w.capacity; i++) {
        const p = particles[i];
        if (w.alive[i] === 0) {
          p.x = HIDDEN;
          p.y = HIDDEN;
          continue;
        }
        let x = prevX[i] + (posX[i] - prevX[i]) * alpha;
        let y = prevY[i] + (posY[i] - prevY[i]) * alpha;
        let a = baseAlpha;
        if (w.state[i] === STATE_ABSORBED) {
          const age = shown - w.arrivalTick[i];
          if (age >= fadeTicks) {
            p.x = HIDDEN;
            p.y = HIDDEN;
            continue;
          }
          if (age > 0) {
            const f = age / fadeTicks;
            const e = f * f * (3 - 2 * f);
            x = posX[i] + (eggX - posX[i]) * pull * e;
            y = posY[i] + (eggY - posY[i]) * pull * e;
            a = baseAlpha * (1 - f) * (1 - f);
          }
        }
        p.x = x;
        p.y = y;
        if (p.alpha !== a) p.alpha = a;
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
      for (const p of particles) p.alpha = baseAlpha;
    },
    destroy() {
      container.destroy({ children: true });
    },
  };
}
