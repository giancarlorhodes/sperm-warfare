/**
 * Organic obstacle tissue. The left lobe is baked once into textures; the
 * right lobe reuses them, mirrored (the geometry is mirrored by construction).
 *
 * Truthful edges: the outermost solid layer IS the collision boundary (the
 * union of obstacle circles). Creases are rounded with a fillet equal to the
 * racer radius, which only covers space no racer body can reach. Inner
 * layers are inward offsets of that outline, giving depth without changing
 * the visible boundary. Only a faint, low-alpha glow lies outside it.
 */
import { Container, Sprite, type Texture } from 'pixi.js';
import { RENDER, type RenderQuality } from '../config/render';
import type { Arena } from '../sim';
import { distanceTransform, rampColor } from './distance-transform';
import { canvasTexture, hashUnit } from './textures';
import { creaseFillets, offsetCircles, type Circle } from './tissue-geometry';

export interface ObstacleLayer {
  readonly container: Container;
  update(t: number): void;
  destroy(): void;
}

const TAU = Math.PI * 2;

export function lobeCircles(arena: Arena, lobe: number): Circle[] {
  const [start, end] = arena.lobes[lobe];
  const out: Circle[] = [];
  for (let k = start; k < end; k++) {
    out.push({ x: arena.obstacleX[k], y: arena.obstacleY[k], r: arena.obstacleR[k] });
  }
  return out;
}

export function createObstacleLayer(
  arena: Arena,
  quality: RenderQuality,
  filletRadius: number,
): ObstacleLayer {
  const o = RENDER.obstacle;
  const ppu = o.pixelsPerUnit;
  const circles = lobeCircles(arena, 0);
  const [minX, minY, maxX, maxY] = arena.lobeBounds[0];
  const m = o.glowWidth + 6;
  const x0 = minX - m;
  const y0 = minY - m;
  const w = maxX - minX + 2 * m;
  const h = maxY - minY + 2 * m;

  const bake = (draw: (ctx: CanvasRenderingContext2D) => void): Texture =>
    canvasTexture(w * ppu, h * ppu, (ctx) => {
      ctx.scale(ppu, ppu);
      ctx.translate(-x0, -y0);
      draw(ctx);
    });

  const textures: Texture[] = [
    bake((ctx) => {
      // Mask of the true outline (collision circles + body-radius crease fillets) ...
      fillUnion(ctx, circles, 0, filletRadius, '#ffffff');
      // ... then shade every pixel by its true distance to that outline.
      shadeTissue(ctx, ppu, x0, y0);
    }),
    bake((ctx) => drawCells(ctx, circles, quality.tissueCells, 41)),
  ];
  if (quality.tissueMotion) {
    textures.push(bake((ctx) => drawCells(ctx, circles, quality.tissueCells, 42)));
  }

  const container = new Container();
  const cellSprites: Sprite[][] = [];
  for (const mirrored of [false, true]) {
    const sprites = textures.map((t) => {
      const s = new Sprite(t);
      s.width = w;
      s.height = h;
      if (mirrored) {
        s.scale.x = -s.scale.x;
        s.position.set(arena.width - x0, y0);
      } else {
        s.position.set(x0, y0);
      }
      container.addChild(s);
      return s;
    });
    cellSprites.push(sprites.slice(1));
  }

  return {
    container,
    update(t) {
      if (!quality.tissueMotion) return;
      // Two cell layers cross-fade slowly: a gentle sense of living tissue.
      const a = 0.5 + 0.5 * Math.sin((TAU * t) / o.motionPeriod);
      for (const [cellsA, cellsB] of cellSprites) {
        cellsA.alpha = 0.35 + 0.65 * a;
        cellsB.alpha = 0.35 + 0.65 * (1 - a);
      }
    },
    destroy() {
      container.destroy({ children: true });
      for (const t of textures) t.destroy(true);
    },
  };
}

/** Fills the union of circles offset by d, with crease fillets of radius f. */
export function fillUnion(
  ctx: CanvasRenderingContext2D,
  circles: readonly Circle[],
  d: number,
  f: number,
  style: string,
): void {
  const cs = offsetCircles(circles, d);
  // One path, every sub-path with the same winding: nonzero fill = union.
  ctx.beginPath();
  for (const c of cs) {
    ctx.moveTo(c.x + c.r, c.y);
    ctx.arc(c.x, c.y, c.r, 0, TAU);
  }
  for (const fl of creaseFillets(cs, f)) {
    const area =
      fl.ax * fl.tay -
      fl.tax * fl.ay +
      (fl.tax * fl.tby - fl.tbx * fl.tay) +
      (fl.tbx * fl.by - fl.bx * fl.tby + (fl.bx * fl.ay - fl.ax * fl.by));
    const a1 = Math.atan2(fl.tay - fl.fy, fl.tax - fl.fx);
    const a2 = Math.atan2(fl.tby - fl.fy, fl.tbx - fl.fx);
    const cross = (fl.tax - fl.fx) * (fl.tby - fl.fy) - (fl.tay - fl.fy) * (fl.tbx - fl.fx);
    if (area > 0) {
      ctx.moveTo(fl.ax, fl.ay);
      ctx.lineTo(fl.tax, fl.tay);
      ctx.arc(fl.fx, fl.fy, fl.fr, a1, a2, cross < 0);
      ctx.lineTo(fl.bx, fl.by);
    } else {
      ctx.moveTo(fl.bx, fl.by);
      ctx.lineTo(fl.tbx, fl.tby);
      ctx.arc(fl.fx, fl.fy, fl.fr, a2, a1, cross > 0);
      ctx.lineTo(fl.ax, fl.ay);
    }
    ctx.closePath();
  }
  ctx.fillStyle = style;
  ctx.fill('nonzero');
}

/** '#rrggbb' -> [r, g, b]. */
function rgb(hex: string): [number, number, number] {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/** Smooth 2-D value noise in [0, 1] on a lattice of `cell` world units (decorative). */
function valueNoise2D(x: number, y: number, cell: number, salt: number): number {
  const gx = x / cell;
  const gy = y / cell;
  const ix = Math.floor(gx);
  const iy = Math.floor(gy);
  const fx = gx - ix;
  const fy = gy - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const h = (a: number, b: number) => hashUnit(salt, (a * 73856093) ^ (b * 19349663));
  const top = h(ix, iy) + (h(ix + 1, iy) - h(ix, iy)) * sx;
  const bottom = h(ix, iy + 1) + (h(ix + 1, iy + 1) - h(ix, iy + 1)) * sx;
  return top + (bottom - top) * sy;
}

/**
 * Replaces the white outline mask on ctx with shaded tissue: a colour ramp by
 * depth inside the outline (bright membrane edge -> dark core), gentle
 * organic brightness variation, and a faint glow outside. Pixels are
 * anti-aliased using the mask coverage.
 */
function shadeTissue(ctx: CanvasRenderingContext2D, ppu: number, x0: number, y0: number): void {
  const o = RENDER.obstacle;
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  const img = ctx.getImageData(0, 0, W, H);
  const px = img.data;
  const n = W * H;
  const inside = new Uint8Array(n);
  const outside = new Uint8Array(n);
  for (let p = 0; p < n; p++) {
    const a = px[p * 4 + 3];
    inside[p] = a >= 128 ? 1 : 0;
    outside[p] = a >= 128 ? 0 : 1;
  }
  const depth = distanceTransform(outside, W, H); // inside pixels: distance to the outline
  const away = distanceTransform(inside, W, H); // outside pixels: distance to the outline
  const stops = o.layers.map(([inset, color]) => [inset, ...rgb(color)] as const);
  const glow = rgb(o.glowColor);
  const c = new Float64Array(3);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      const cover = px[p * 4 + 3] / 255;
      const outWu = away[p] / ppu;
      const g = outWu < o.glowWidth ? (1 - outWu / o.glowWidth) ** 2 * o.glowAlpha : 0;
      if (cover <= 0) {
        px[p * 4] = glow[0];
        px[p * 4 + 1] = glow[1];
        px[p * 4 + 2] = glow[2];
        px[p * 4 + 3] = Math.round(g * 255);
        continue;
      }
      rampColor(stops, Math.max(0, depth[p] - 0.5) / ppu, c);
      const wx = x0 + x / ppu;
      const wy = y0 + y / ppu;
      const k = 0.9 + 0.2 * valueNoise2D(wx, wy, 70, 7) + 0.06 * valueNoise2D(wx, wy, 23, 8);
      // Blend the anti-aliased edge over the glow.
      const ga = o.glowAlpha * (1 - cover);
      const a = cover + ga;
      px[p * 4] = Math.min(255, (c[0] * k * cover + glow[0] * ga) / a);
      px[p * 4 + 1] = Math.min(255, (c[1] * k * cover + glow[1] * ga) / a);
      px[p * 4 + 2] = Math.min(255, (c[2] * k * cover + glow[2] * ga) / a);
      px[p * 4 + 3] = Math.round(a * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
}

function drawCells(
  ctx: CanvasRenderingContext2D,
  circles: readonly Circle[],
  count: number,
  salt: number,
): void {
  const o = RENDER.obstacle;
  ctx.save();
  // Clip to the interior (a little inside the boundary) so cells never touch the edge.
  const inner = offsetCircles(circles, -8);
  ctx.beginPath();
  for (const c of inner) {
    ctx.moveTo(c.x + c.r, c.y);
    ctx.arc(c.x, c.y, c.r, 0, TAU);
  }
  ctx.clip();
  const rMax = Math.max(...circles.map((c) => c.r));
  let placed = 0;
  for (let k = 0; placed < count && k < count * 20; k++) {
    const c = circles[Math.floor(hashUnit(salt, k * 4) * circles.length)];
    // Area-weighted circle choice.
    if (hashUnit(salt, k * 4 + 1) > (c.r * c.r) / (rMax * rMax)) continue;
    const a = hashUnit(salt, k * 4 + 2) * TAU;
    const d = c.r * Math.sqrt(hashUnit(salt, k * 4 + 3));
    const x = c.x + Math.cos(a) * d;
    const y = c.y + Math.sin(a) * d;
    const s = 9 + 22 * hashUnit(salt + 100, k);
    const g = ctx.createRadialGradient(x, y, 0, x, y, s);
    g.addColorStop(0, o.cellColor);
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(x, y, s, s * (0.75 + 0.25 * hashUnit(salt + 200, k)), a, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = o.cellRim;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = o.cellNucleus;
    ctx.beginPath();
    ctx.arc(x + s * 0.15, y - s * 0.1, s * 0.18, 0, TAU);
    ctx.fill();
    placed++;
  }
  ctx.restore();
}
