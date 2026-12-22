/**
 * The egg: the battlefield's focal point. Neutral pearl/rose so it belongs to
 * neither team. All textures are baked once; animation only changes alpha,
 * scale and rotation of a few sprites.
 *
 * Layers (back to front): breathing corona, zona pellucida with follicle-like
 * cells and the membrane line, cytoplasm with nucleus, slowly turning
 * granules, soft inner glow.
 *
 * The membrane ring never changes size: only the corona and inner glow
 * breathe, so nothing implies a changing collision or arrival radius.
 */
import { Container, Sprite, type Texture } from 'pixi.js';
import { RENDER, type RenderQuality } from '../config/render';
import type { Arena } from '../sim';
import { canvasTexture, hashUnit, radialTexture } from './textures';

export interface EggLayer {
  readonly container: Container;
  /** t = render time in seconds. */
  update(t: number): void;
  destroy(): void;
}

const TAU = Math.PI * 2;

export function createEggLayer(arena: Arena, quality: RenderQuality): EggLayer {
  const e = RENDER.egg;
  const ppu = e.pixelsPerUnit;
  const R = arena.membraneRadius;
  const r = arena.eggRadius;
  const textures: Texture[] = [];
  const keep = (t: Texture) => (textures.push(t), t);

  const container = new Container();
  container.position.set(arena.eggX, arena.eggY);

  const sprite = (texture: Texture, worldSize: number): Sprite => {
    const s = new Sprite(texture);
    s.anchor.set(0.5);
    s.width = s.height = worldSize;
    return s;
  };

  // Corona: soft rose glow that breathes.
  const corona = sprite(
    keep(
      radialTexture(256, [
        [0, e.coronaColor],
        [0.42, e.coronaColor],
        [1, 'rgba(0, 0, 0, 0)'],
      ]),
    ),
    R * 2 * e.coronaScale,
  );
  corona.blendMode = 'add';
  const coronaScale = corona.scale.x;

  // Zona pellucida, membrane line and follicle-like cells (static).
  const outerSize = (R + 60) * 2;
  const outer = sprite(
    keep(
      canvasTexture(outerSize * ppu, outerSize * ppu, (ctx) => {
        ctx.scale(ppu, ppu);
        ctx.translate(outerSize / 2, outerSize / 2);
        drawZona(ctx, r, R);
      }),
    ),
    outerSize,
  );

  // Cytoplasm and nucleus (static).
  const cyto = sprite(
    keep(
      canvasTexture(r * 2 * ppu, r * 2 * ppu, (ctx) => {
        ctx.scale(ppu, ppu);
        ctx.translate(r, r);
        drawCytoplasm(ctx, r);
      }),
    ),
    r * 2,
  );

  // Granules: a separate layer that turns very slowly.
  const granules = sprite(
    keep(
      canvasTexture(r * 2 * ppu, r * 2 * ppu, (ctx) => {
        ctx.scale(ppu, ppu);
        ctx.translate(r, r);
        drawGranules(ctx, r, quality.eggGranules);
      }),
    ),
    r * 2,
  );

  // Soft inner glow that breathes with the corona.
  const glow = sprite(
    keep(
      radialTexture(128, [
        [0, 'rgba(255, 250, 240, 0.35)'],
        [0.6, 'rgba(255, 245, 240, 0.12)'],
        [1, 'rgba(255, 250, 240, 0)'],
      ]),
    ),
    r * 2.1,
  );
  glow.blendMode = 'add';

  container.addChild(corona, outer, cyto, granules, glow);

  return {
    container,
    update(t) {
      const b = Math.sin((TAU * t) / e.breathPeriod);
      corona.alpha = 1 + e.breathAlpha * b - e.breathAlpha;
      corona.scale.set(coronaScale * (1 + e.breathScale * b));
      glow.alpha = 0.22 + 0.06 * b;
      granules.rotation = t * e.granuleSpin;
    },
    destroy() {
      container.destroy({ children: true });
      for (const t of textures) t.destroy(true);
    },
  };
}

function drawZona(ctx: CanvasRenderingContext2D, r: number, R: number): void {
  const e = RENDER.egg;
  // Translucent zona: brighter toward the membrane.
  const zona = ctx.createRadialGradient(0, 0, r * 0.95, 0, 0, R);
  zona.addColorStop(0, e.zonaInner);
  zona.addColorStop(0.85, e.zonaColor);
  zona.addColorStop(1, 'rgba(255, 222, 234, 0.18)');
  ctx.fillStyle = zona;
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, TAU);
  ctx.arc(0, 0, r * 0.95, 0, TAU, true);
  ctx.fill();

  // Fine radial fibres give the zona an organic, layered texture.
  ctx.strokeStyle = 'rgba(255, 240, 246, 0.10)';
  ctx.lineWidth = 0.8;
  for (let k = 0; k < 220; k++) {
    const a = hashUnit(11, k) * TAU;
    const r0 = r + (R - r) * hashUnit(12, k) * 0.6;
    const r1 = r0 + (R - r) * (0.15 + 0.35 * hashUnit(13, k));
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
    ctx.lineTo(Math.cos(a + 0.03) * r1, Math.sin(a + 0.03) * r1);
    ctx.stroke();
  }

  // Membrane: a clear, readable outer line (does not animate).
  ctx.strokeStyle = e.membraneColor;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 225, 235, 0.25)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.96, 0, TAU);
  ctx.stroke();

  // Follicle-like cells just outside the membrane.
  for (let k = 0; k < e.coronaCells; k++) {
    const a = (k / e.coronaCells) * TAU + hashUnit(14, k) * 0.2;
    const d = R + 12 + hashUnit(15, k) * 30;
    const s = 7 + hashUnit(16, k) * 7;
    const x = Math.cos(a) * d;
    const y = Math.sin(a) * d;
    const g = ctx.createRadialGradient(x, y, 0, x, y, s);
    g.addColorStop(0, e.coronaCellColor);
    g.addColorStop(1, 'rgba(240, 190, 205, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(x, y, s, s * 0.75, a, 0, TAU);
    ctx.fill();
  }
}

function drawCytoplasm(ctx: CanvasRenderingContext2D, r: number): void {
  const e = RENDER.egg;
  const body = ctx.createRadialGradient(-r * 0.15, -r * 0.2, 0, 0, 0, r);
  body.addColorStop(0, e.cytoplasmInner);
  body.addColorStop(0.75, e.cytoplasmOuter);
  body.addColorStop(1, 'rgba(236, 186, 200, 0.65)');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.fill();

  // Subtle organic variation: faint overlapping blotches.
  for (let k = 0; k < 18; k++) {
    const a = hashUnit(21, k) * TAU;
    const d = r * 0.75 * Math.sqrt(hashUnit(22, k));
    const s = r * (0.15 + 0.25 * hashUnit(23, k));
    const x = Math.cos(a) * d;
    const y = Math.sin(a) * d;
    const g = ctx.createRadialGradient(x, y, 0, x, y, s);
    const light = k % 2 === 0;
    g.addColorStop(0, light ? 'rgba(255, 250, 244, 0.10)' : 'rgba(205, 150, 165, 0.10)');
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, s, 0, TAU);
    ctx.fill();
  }

  // Nucleus with a nucleolus, slightly off-centre.
  const nx = -r * 0.2;
  const ny = -r * 0.12;
  const nr = r * 0.3;
  const n = ctx.createRadialGradient(nx, ny, nr * 0.2, nx, ny, nr);
  n.addColorStop(0, 'rgba(240, 200, 214, 0.35)');
  n.addColorStop(0.8, e.nucleusColor);
  n.addColorStop(1, 'rgba(214, 150, 172, 0.15)');
  ctx.fillStyle = n;
  ctx.beginPath();
  ctx.arc(nx, ny, nr, 0, TAU);
  ctx.fill();
  ctx.fillStyle = e.nucleolusColor;
  ctx.beginPath();
  ctx.arc(nx + nr * 0.25, ny + nr * 0.1, nr * 0.22, 0, TAU);
  ctx.fill();
}

function drawGranules(ctx: CanvasRenderingContext2D, r: number, count: number): void {
  const e = RENDER.egg;
  for (let k = 0; k < count; k++) {
    const a = hashUnit(31, k) * TAU;
    // Denser toward the periphery, like cortical granules.
    const d = r * 0.92 * Math.sqrt(0.15 + 0.85 * hashUnit(32, k));
    const s = 0.8 + 2 * hashUnit(33, k);
    ctx.fillStyle = k % 3 === 0 ? e.granuleLight : e.granuleColor;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * d, Math.sin(a) * d, s, 0, TAU);
    ctx.fill();
  }
}
