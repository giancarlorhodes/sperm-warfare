import { CanvasSource, Texture } from 'pixi.js';

/** Creates a mipmapped texture from a canvas drawn once at startup. */
export function canvasTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width);
  canvas.height = Math.ceil(height);
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx);
  const source = new CanvasSource({ resource: canvas, autoGenerateMipmaps: true });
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
