import { CanvasSource, Texture } from 'pixi.js';
import { hash32 } from '../sim';

/** Creates a texture from a canvas drawn once at startup (mipmapped by default). */
export function canvasTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
  mipmaps = true,
): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(width));
  canvas.height = Math.max(1, Math.ceil(height));
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx);
  const source = new CanvasSource({ resource: canvas, autoGenerateMipmaps: mipmaps });
  return new Texture({ source });
}

/** Soft radial gradient disc, e.g. glows and coronas. */
export function radialTexture(size: number, stops: readonly [number, string][]): Texture {
  return canvasTexture(size, size, (ctx) => {
    const c = size / 2;
    const g = ctx.createRadialGradient(c, c, 0, c, c, c);
    for (const [offset, color] of stops) g.addColorStop(offset, color);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  });
}

/** Deterministic pseudo-random number in [0, 1) for decorative layout (never for gameplay). */
export function hashUnit(salt: number, k: number): number {
  return hash32((Math.imul(k, 0x9e3779b1) ^ Math.imul(salt, 0x85ebca6b)) >>> 0) / 4294967296;
}
