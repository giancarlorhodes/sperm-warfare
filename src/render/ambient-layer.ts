/**
 * Ambient suspended particles ("motes"): round, desaturated and dim, so they
 * never read as swimmers. Purely decorative: positions are a function of
 * render time, wrapped around the arena. No gameplay forces.
 */
import { Particle, ParticleContainer, type Texture } from 'pixi.js';
import type { Arena } from '../sim';
import { hashUnit, radialTexture } from './textures';

export interface AmbientLayerOptions {
  readonly count: number;
  readonly color: number;
  readonly alpha: number;
  /** Mote diameter in world units. */
  readonly size: number;
  /** Drift speed in world units per second. */
  readonly speed: number;
  readonly sway: number;
  readonly swayPeriodMin: number;
  readonly swayPeriodMax: number;
  /** Distinguishes layers. */
  readonly salt: number;
}

export interface AmbientLayer {
  readonly container: ParticleContainer;
  update(t: number): void;
  destroy(): void;
}

const TAU = Math.PI * 2;

export function createAmbientLayer(arena: Arena, o: AmbientLayerOptions): AmbientLayer {
  const texture: Texture = radialTexture(32, [
    [0, 'rgba(255, 255, 255, 1)'],
    [0.45, 'rgba(255, 255, 255, 0.45)'],
    [1, 'rgba(255, 255, 255, 0)'],
  ]);
  const n = o.count;
  const x0 = new Float32Array(n);
  const y0 = new Float32Array(n);
  const vx = new Float32Array(n);
  const vy = new Float32Array(n);
  const perpX = new Float32Array(n);
  const perpY = new Float32Array(n);
  const swayW = new Float32Array(n);
  const swayP = new Float32Array(n);

  const container = new ParticleContainer({
    texture,
    dynamicProperties: { position: true, rotation: false, uvs: false, vertex: false, color: false },
  });
  const particles: Particle[] = [];
  for (let i = 0; i < n; i++) {
    const h = (k: number) => hashUnit(o.salt, i * 8 + k);
    x0[i] = h(0) * arena.width;
    y0[i] = h(1) * arena.height;
    const a = h(2) * TAU;
    const v = o.speed * (0.3 + 0.7 * h(3));
    vx[i] = Math.cos(a) * v;
    vy[i] = Math.sin(a) * v;
    perpX[i] = -Math.sin(a);
    perpY[i] = Math.cos(a);
    swayW[i] = TAU / (o.swayPeriodMin + (o.swayPeriodMax - o.swayPeriodMin) * h(4));
    swayP[i] = h(5) * TAU;
    const scale = (o.size * (0.5 + h(6))) / 32;
    const p = new Particle({
      texture,
      anchorX: 0.5,
      anchorY: 0.5,
      scaleX: scale,
      scaleY: scale,
      tint: o.color,
      alpha: o.alpha * (0.5 + 0.5 * h(7)),
    });
    particles.push(p);
    container.addParticle(p);
  }

  const W = arena.width;
  const H = arena.height;
  const wrap = (v: number, size: number) => v - Math.floor(v / size) * size;

  return {
    container,
    update(t) {
      for (let i = 0; i < n; i++) {
        const s = Math.sin(t * swayW[i] + swayP[i]) * o.sway;
        const p = particles[i];
        p.x = wrap(x0[i] + vx[i] * t + perpX[i] * s, W);
        p.y = wrap(y0[i] + vy[i] * t + perpY[i] * s, H);
      }
    },
    destroy() {
      container.destroy({ children: true });
      texture.destroy(true);
    },
  };
}
