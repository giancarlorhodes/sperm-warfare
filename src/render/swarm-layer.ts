/**
 * Swarm rendering: one Particle per unit in a single ParticleContainer
 * (one draw call). Reads world state only, never writes it.
 *
 * Phase 1B.1 uses a static placeholder swimmer texture tinted per team.
 * Phase 1B.3 replaces it with the animated flagellum atlas.
 */
import { Particle, ParticleContainer, type Texture } from 'pixi.js';
import { RENDER } from '../config/render';
import { STATE_ABSORBED, type World } from '../sim';

/** Off-screen position for hidden particles (absorbed units; fades arrive in 1B.4). */
const HIDDEN = -1e5;
import { canvasTexture } from './textures';

export interface SwarmLayer {
  readonly container: ParticleContainer;
  /** Positions and orients every particle, interpolating prev -> current by alpha in [0, 1]. */
  sync(world: World, alpha: number): void;
  destroy(): void;
}

/**
 * White placeholder swimmer pointing along +x: teardrop head on the right,
 * tapered straight tail to the left. Returns the texture and the head-centre
 * anchor so the particle rotates around the head.
 */
function createPlaceholderTexture(world: World): { texture: Texture; anchorX: number } {
  const ppu = RENDER.swarm.texturePixelsPerUnit;
  const { length, headLength, headWidth } = world.config.racer;
  const pad = 2;
  const w = length * ppu + pad * 2;
  const h = headWidth * ppu * 1.6 + pad * 2;
  const headCx = w - pad - (headLength * ppu) / 2;
  const cy = h / 2;
  const texture = canvasTexture(w, h, (ctx) => {
    // Tail: tapered line from the head back to the tip.
    const tailStart = headCx - (headLength * ppu) / 2;
    const tailTip = pad;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.beginPath();
    ctx.moveTo(tailStart, cy - ppu * 0.6);
    ctx.lineTo(tailTip, cy);
    ctx.lineTo(tailStart, cy + ppu * 0.6);
    ctx.closePath();
    ctx.fill();
    // Head: soft-edged ellipse.
    const g = ctx.createRadialGradient(headCx, cy, 0, headCx, cy, (headLength * ppu) / 2);
    g.addColorStop(0, 'rgba(255, 255, 255, 1)');
    g.addColorStop(0.7, 'rgba(255, 255, 255, 0.9)');
    g.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(headCx, cy, (headLength * ppu) / 2, (headWidth * ppu) / 2, 0, 0, Math.PI * 2);
    ctx.fill();
  });
  return { texture, anchorX: headCx / w };
}

export function createSwarmLayer(world: World): SwarmLayer {
  const { texture, anchorX } = createPlaceholderTexture(world);
  const scale = 1 / RENDER.swarm.texturePixelsPerUnit;
  const container = new ParticleContainer({
    texture,
    dynamicProperties: { position: true, rotation: true, uvs: false, color: false, vertex: false },
  });
  container.blendMode = RENDER.swarm.blendMode;

  const particles: Particle[] = [];
  for (let i = 0; i < world.capacity; i++) {
    const p = new Particle({
      texture,
      anchorX,
      anchorY: 0.5,
      scaleX: scale,
      scaleY: scale,
      tint: RENDER.teamColors[world.team[i]],
      alpha: RENDER.swarm.alpha,
    });
    particles.push(p);
    container.addParticle(p);
  }

  return {
    container,
    sync(w, alpha) {
      for (let i = 0; i < w.capacity; i++) {
        const p = particles[i];
        if (w.state[i] === STATE_ABSORBED) {
          p.x = HIDDEN;
          p.y = HIDDEN;
          continue;
        }
        p.x = w.prevX[i] + (w.posX[i] - w.prevX[i]) * alpha;
        p.y = w.prevY[i] + (w.posY[i] - w.prevY[i]) * alpha;
        const hx = w.prevHeadX[i] + (w.headX[i] - w.prevHeadX[i]) * alpha;
        const hy = w.prevHeadY[i] + (w.headY[i] - w.prevHeadY[i]) * alpha;
        p.rotation = Math.atan2(hy, hx);
      }
    },
    destroy() {
      container.destroy({ children: true });
      texture.destroy(true);
    },
  };
}
