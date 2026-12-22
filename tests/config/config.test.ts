import { describe, expect, it } from 'vitest';
import { ARENA } from '../../src/config/arena';
import { RENDER } from '../../src/config/render';

describe('configuration', () => {
  it('uses the approved 4000 x 2400 landscape arena', () => {
    expect(ARENA.width).toBe(4000);
    expect(ARENA.height).toBe(2400);
    expect(ARENA.width).toBeGreaterThan(ARENA.height);
  });

  it('caps render resolution at a sane value', () => {
    expect(RENDER.maxResolution).toBeGreaterThanOrEqual(1);
    expect(RENDER.maxResolution).toBeLessThanOrEqual(2);
  });
});
