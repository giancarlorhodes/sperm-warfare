/**
 * Procedural swimmer atlas: every animation frame (wave phase x turn curl x
 * team) is drawn ONCE at startup with Canvas 2D into a single power-of-two
 * texture. All frames share one texture source, so the whole swarm is drawn
 * by one ParticleContainer and animation is just a UV change per particle.
 */
import { CanvasSource, Rectangle, RendererType, Texture, type Renderer } from 'pixi.js';
import { RENDER, type RenderQuality, type SwimmerPalette } from '../config/render';
import {
  createAtlasLayout,
  frameIndex,
  frameOrigin,
  swimmerCellGeometry,
  type AtlasLayout,
  type SwimmerCellGeometry,
} from './atlas-layout';
import { tailCenterline, tailHalfWidth } from './flagellum';
import { curlForIndex } from './swim-anim';

export interface SwimmerAtlas {
  readonly layout: AtlasLayout;
  readonly geometry: SwimmerCellGeometry;
  readonly source: CanvasSource;
  readonly canvas: HTMLCanvasElement;
  /** One texture per frame, indexed by frameIndex(). All share `source`. */
  readonly frames: readonly Texture[];
  destroy(): void;
}

export interface SwimmerAtlasOptions {
  readonly quality: RenderQuality;
  /** Multiplies the cell size (the dev preview uses a large atlas for close-ups). */
  readonly cellScale?: number;
  readonly mipmaps?: boolean;
}

export function createSwimmerAtlas(opts: SwimmerAtlasOptions): SwimmerAtlas {
  const s = opts.cellScale ?? 1;
  const a = RENDER.atlas;
  const layout = createAtlasLayout({
    cellWidth: a.cellWidth * s,
    cellHeight: a.cellHeight * s,
    gutter: a.gutter * s,
    phases: opts.quality.phases,
    curls: opts.quality.curls,
    teams: RENDER.swimmer.palette.length,
  });
  const geometry = swimmerCellGeometry(layout, RENDER.swimmer);
  const canvas = document.createElement('canvas');
  canvas.width = layout.width;
  canvas.height = layout.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is unavailable');

  const tx = new Float64Array(RENDER.flagellum.segments + 1);
  const ty = new Float64Array(RENDER.flagellum.segments + 1);
  for (let team = 0; team < layout.teams; team++) {
    for (let c = 0; c < layout.curls; c++) {
      for (let p = 0; p < layout.phases; p++) {
        const o = frameOrigin(layout, frameIndex(layout, team, c, p));
        drawSwimmer(ctx, o.x, o.y, geometry, RENDER.swimmer.palette[team], {
          phase: p / layout.phases,
          curl: curlForIndex(c, layout.curls),
          glow: opts.quality.swimmerGlow,
          tx,
          ty,
        });
      }
    }
  }

  const source = new CanvasSource({ resource: canvas, autoGenerateMipmaps: opts.mipmaps ?? true });
  const frames: Texture[] = [];
  for (let i = 0; i < layout.frameCount; i++) {
    const o = frameOrigin(layout, i);
    frames.push(
      new Texture({ source, frame: new Rectangle(o.x, o.y, layout.cellWidth, layout.cellHeight) }),
    );
  }
  return {
    layout,
    geometry,
    source,
    canvas,
    frames,
    destroy() {
      for (const f of frames) f.destroy(false);
      source.destroy();
    },
  };
}

interface FrameParams {
  phase: number;
  curl: number;
  glow: boolean;
  tx: Float64Array;
  ty: Float64Array;
}

function drawSwimmer(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  g: SwimmerCellGeometry,
  pal: SwimmerPalette,
  f: FrameParams,
): void {
  const shape = RENDER.flagellum;
  const n = shape.segments;
  const cx = ox + g.headCx;
  const cy = oy + g.cy;
  const bx = ox + g.tailBaseX;
  tailCenterline(f.phase, f.curl, g.tailLength, shape, f.tx, f.ty);

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 1. Restrained baked glow: a faint wide stroke along the tail and a halo around the head.
  if (f.glow) {
    ctx.globalAlpha = 0.07;
    ctx.strokeStyle = pal.edge;
    ctx.lineWidth = g.tailBaseWidth * 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (let k = 0; k <= n; k++) ctx.lineTo(bx + f.tx[k], cy + f.ty[k]);
    ctx.stroke();
    ctx.globalAlpha = 1;
    const halo = ctx.createRadialGradient(cx, cy, g.headWidth * 0.3, cx, cy, g.glowRadius);
    halo.addColorStop(0, withAlpha(pal.edge, 0.32));
    halo.addColorStop(1, withAlpha(pal.edge, 0));
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, g.glowRadius, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2. Flagellum: a tapered ribbon around the traveling-wave centreline, fading to the tip.
  ctx.beginPath();
  for (let k = 0; k <= n; k++) {
    const [nx, ny] = normalAt(f.tx, f.ty, k, n);
    const hw = tailHalfWidth(k / n, g.tailBaseWidth, g.tailTipWidth);
    const x = bx + f.tx[k] + nx * hw;
    const y = cy + f.ty[k] + ny * hw;
    if (k === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  for (let k = n; k >= 0; k--) {
    const [nx, ny] = normalAt(f.tx, f.ty, k, n);
    const hw = tailHalfWidth(k / n, g.tailBaseWidth, g.tailTipWidth);
    ctx.lineTo(bx + f.tx[k] - nx * hw, cy + f.ty[k] - ny * hw);
  }
  ctx.closePath();
  const tailGrad = ctx.createLinearGradient(bx, cy, bx - g.tailLength, cy);
  tailGrad.addColorStop(0, withAlpha(pal.tail, 0.95));
  tailGrad.addColorStop(1, withAlpha(pal.tail, 0.35));
  ctx.fillStyle = tailGrad;
  ctx.fill();

  // 3. Midpiece: a narrow capsule joining the tail to the head, with faint bands.
  const mx0 = bx - g.midWidth * 0.3;
  const mx1 = cx - g.headLength * 0.35;
  ctx.strokeStyle = pal.body;
  ctx.globalAlpha = 0.92;
  ctx.lineWidth = g.midWidth;
  ctx.beginPath();
  ctx.moveTo(mx0, cy);
  ctx.lineTo(mx1, cy);
  ctx.stroke();
  ctx.globalAlpha = 0.16;
  ctx.strokeStyle = pal.highlight;
  ctx.lineWidth = Math.max(0.5, g.midWidth * 0.35);
  for (let b = 1; b <= 2; b++) {
    const x = mx0 + ((mx1 - mx0) * b) / 3;
    ctx.beginPath();
    ctx.moveTo(x, cy - g.midWidth * 0.45);
    ctx.lineTo(x, cy + g.midWidth * 0.45);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // 4. Head: shaded teardrop-oval with a bright leading cap, internal nucleus and luminous edge.
  const hl = g.headLength / 2;
  const hw = g.headWidth / 2;
  headPath(ctx, cx, cy, hl, hw);
  const body = ctx.createRadialGradient(cx + hl * 0.35, cy - hw * 0.2, 0, cx, cy, hl * 1.15);
  body.addColorStop(0, pal.highlight);
  body.addColorStop(0.42, pal.body);
  body.addColorStop(1, pal.shade);
  ctx.fillStyle = body;
  ctx.fill();

  ctx.save();
  headPath(ctx, cx, cy, hl, hw);
  ctx.clip();
  // Nucleus (darker, toward the back of the head).
  ctx.fillStyle = withAlpha(pal.shade, 0.45);
  ctx.beginPath();
  ctx.ellipse(cx - hl * 0.2, cy + hw * 0.05, hl * 0.45, hw * 0.55, 0, 0, Math.PI * 2);
  ctx.fill();
  // Acrosome cap (bright, at the leading edge).
  ctx.fillStyle = withAlpha(pal.highlight, 0.75);
  ctx.beginPath();
  ctx.ellipse(cx + hl * 0.78, cy, hl * 0.5, hw * 1.1, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  headPath(ctx, cx, cy, hl, hw);
  ctx.strokeStyle = withAlpha(pal.edge, 0.75);
  ctx.lineWidth = Math.max(0.6, g.headWidth * 0.09);
  ctx.stroke();
  ctx.restore();
}

/** Slightly egg-shaped head: rounder at the front, tapering toward the midpiece. */
function headPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  hl: number,
  hw: number,
): void {
  ctx.beginPath();
  ctx.moveTo(cx + hl, cy);
  ctx.bezierCurveTo(
    cx + hl,
    cy - hw * 1.05,
    cx - hl * 0.35,
    cy - hw * 1.05,
    cx - hl,
    cy - hw * 0.25,
  );
  ctx.lineTo(cx - hl, cy + hw * 0.25);
  ctx.bezierCurveTo(cx - hl * 0.35, cy + hw * 1.05, cx + hl, cy + hw * 1.05, cx + hl, cy);
  ctx.closePath();
}

function normalAt(x: Float64Array, y: Float64Array, k: number, n: number): [number, number] {
  const a = k > 0 ? k - 1 : 0;
  const b = k < n ? k + 1 : n;
  const dx = x[b] - x[a];
  const dy = y[b] - y[a];
  const len = Math.hypot(dx, dy) || 1;
  return [-dy / len, dx / len];
}

/** '#rrggbb' -> 'rgba(r, g, b, a)'. */
export function withAlpha(hex: string, alpha: number): string {
  const v = parseInt(hex.slice(1), 16);
  return `rgba(${(v >> 16) & 255}, ${(v >> 8) & 255}, ${v & 255}, ${alpha})`;
}

/**
 * Caps the highest sampled mip level of a texture (WebGL2 only).
 *
 * PixiJS 8.24 on WebGL generates a full mip chain for autoGenerateMipmaps
 * sources and does not apply TextureStyle.lodMaxClamp. Without a cap, very
 * small mip levels would blend neighbouring atlas frames. This binds the
 * source once (which uploads it and generates mips) and lowers
 * TEXTURE_MAX_LEVEL. Returns false where unsupported (no effect).
 */
export function capMipLevels(renderer: Renderer, source: CanvasSource, maxLevel: number): boolean {
  if (renderer.type !== RendererType.WEBGL) return false;
  const glRenderer = renderer as Renderer & {
    gl: WebGL2RenderingContext | WebGLRenderingContext;
    texture: {
      bindSource(s: CanvasSource, location?: number): void;
      getGlSource(s: CanvasSource): { texture: WebGLTexture; target: number };
    };
  };
  const gl = glRenderer.gl;
  if (typeof WebGL2RenderingContext === 'undefined' || !(gl instanceof WebGL2RenderingContext)) {
    return false;
  }
  glRenderer.texture.bindSource(source, 0);
  const glTexture = glRenderer.texture.getGlSource(source);
  gl.bindTexture(glTexture.target, glTexture.texture);
  const level = Math.max(0, Math.min(maxLevel, source.mipLevelCount - 1));
  gl.texParameteri(glTexture.target, gl.TEXTURE_MAX_LEVEL, level);
  return true;
}
