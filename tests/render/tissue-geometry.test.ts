import { describe, expect, it } from 'vitest';
import { ARENA } from '../../src/config/arena';
import { RACER } from '../../src/config/racer';
import { RENDER } from '../../src/config/render';
import { creaseFillets, offsetCircles, type Circle } from '../../src/render/tissue-geometry';
import { buildArena, isClear } from '../../src/sim';

const arena = buildArena(ARENA);
const [start, end] = arena.lobes[0];
const lobe: Circle[] = [];
for (let k = start; k < end; k++) {
  lobe.push({ x: arena.obstacleX[k], y: arena.obstacleY[k], r: arena.obstacleR[k] });
}

describe('obstacle outline geometry (render only)', () => {
  const f = RENDER.obstacle.filletRadius;
  const fillets = creaseFillets(lobe, f);

  it('finds crease fillets on the real lobe', () => {
    expect(fillets.length).toBeGreaterThan(3);
  });

  it('makes each fillet tangent to both circles and clear of every other circle', () => {
    for (const fl of fillets) {
      const a = lobe.find((c) => c.x === fl.ax && c.y === fl.ay)!;
      const b = lobe.find((c) => c.x === fl.bx && c.y === fl.by)!;
      expect(Math.hypot(fl.fx - a.x, fl.fy - a.y)).toBeCloseTo(a.r + f, 6);
      expect(Math.hypot(fl.fx - b.x, fl.fy - b.y)).toBeCloseTo(b.r + f, 6);
      expect(Math.hypot(fl.tax - a.x, fl.tay - a.y)).toBeCloseTo(a.r, 6);
      expect(Math.hypot(fl.tax - fl.fx, fl.tay - fl.fy)).toBeCloseTo(f, 6);
      expect(Math.hypot(fl.tbx - fl.fx, fl.tby - fl.fy)).toBeCloseTo(f, 6);
      for (const c of lobe) {
        expect(Math.hypot(fl.fx - c.x, fl.fy - c.y)).toBeGreaterThanOrEqual(c.r + f - 1e-6);
      }
    }
  });

  it('only fills space no racer body can occupy (fillet radius = racer radius)', () => {
    expect(f).toBe(RACER.radius);
    // A racer pressed into the crease is exactly the fillet circle: its centre
    // is a legal position, and it cannot get any deeper.
    for (const fl of fillets) {
      expect(isClear(arena, fl.fx, fl.fy, RACER.radius - 1e-6)).toBe(true);
    }
  });

  it('offsets circles and drops ones that vanish', () => {
    expect(offsetCircles([{ x: 0, y: 0, r: 10 }], 5)[0].r).toBe(15);
    expect(offsetCircles([{ x: 0, y: 0, r: 10 }], -12)).toHaveLength(0);
  });

  it('ignores circles that do not overlap or are nested', () => {
    expect(
      creaseFillets(
        [
          { x: 0, y: 0, r: 10 },
          { x: 100, y: 0, r: 10 },
          { x: 2, y: 0, r: 3 },
        ],
        5,
      ),
    ).toHaveLength(0);
  });
});
