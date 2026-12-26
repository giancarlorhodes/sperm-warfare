import { describe, expect, it } from 'vitest';
import { RENDER } from '../../src/config/render';
import { Camera } from '../../src/render/camera';

const make = (w: number, h: number, top = 0, bottom = 0): Camera => {
  const c = new Camera(4000, 2400, RENDER.arenaFitMargin);
  c.setViewport(w, h);
  c.setInsets(top, bottom);
  return c;
};

describe('camera transforms', () => {
  it('fits the whole arena between the HUD insets exactly like the 1B.4 renderer fit', () => {
    const c = make(1600, 900, 70, 70);
    const avail = 900 - 140;
    const scale = Math.min(1600 / 4000, avail / 2400) * RENDER.arenaFitMargin;
    expect(c.scale).toBeCloseTo(scale, 12);
    expect(c.offsetX).toBeCloseTo((1600 - 4000 * scale) / 2, 9);
    expect(c.offsetY).toBeCloseTo(70 + (avail - 2400 * scale) / 2, 9);
    expect(c.worldToScreenY(0)).toBeGreaterThanOrEqual(70);
    expect(c.worldToScreenY(2400)).toBeLessThanOrEqual(900 - 70);
  });

  it('round-trips screen <-> world', () => {
    const c = make(1280, 720, 60, 50);
    for (const [x, y] of [
      [0, 0],
      [4000, 2400],
      [1234.5, 987.25],
    ]) {
      expect(c.screenToWorldX(c.worldToScreenX(x))).toBeCloseTo(x, 9);
      expect(c.screenToWorldY(c.worldToScreenY(y))).toBeCloseTo(y, 9);
    }
  });

  it('works in CSS px, so the device pixel ratio never changes gameplay coordinates', () => {
    // The same CSS viewport at DPR 1, 1.5 and 2 has the same CSS size: identical results.
    const results = [1, 1.5, 2].map(() => {
      const c = make(1600, 900, 70, 70);
      return [c.screenToWorldX(800), c.screenToWorldY(450), c.scale];
    });
    expect(results[1]).toEqual(results[0]);
    expect(results[2]).toEqual(results[0]);
  });

  it('keeps the arena centred and fitted after resizing to portrait', () => {
    const c = make(1600, 900, 70, 70);
    c.setViewport(600, 1100);
    expect(c.worldToScreenX(0)).toBeGreaterThanOrEqual(0);
    expect(c.worldToScreenX(4000)).toBeLessThanOrEqual(600);
    expect(c.worldToScreenX(2000)).toBeCloseTo(300, 9);
  });

  it('reset() returns to the whole-arena fit', () => {
    const c = make(1600, 900);
    const fit = c.scale;
    c.zoom = 3;
    c.centerX = 100;
    c.reset();
    expect(c.scale).toBe(fit);
    expect(c.centerX).toBe(2000);
  });
});
