import { describe, expect, it } from 'vitest';
import { buildMatchConfig } from '../../src/config';
import { createMatch, queryRadius, rebuildGrid, STATE_ABSORBED, type World } from '../../src/sim';
import { createRng, nextFloat, range } from '../../src/sim/rng';

const config = buildMatchConfig('reference', 'fixed', { perTeam: 400 });

/** Scatters units over the arena, including exact edges and a crowded cell; absorbs a few. */
function scattered(seed: number): World {
  const world = createMatch(config, seed);
  const rng = createRng(seed);
  const W = world.arena.width;
  const H = world.arena.height;
  for (let i = 0; i < world.capacity; i++) {
    world.posX[i] = range(rng, 0, W);
    world.posY[i] = range(rng, 0, H);
  }
  // Edges and corners.
  world.posX[0] = 0;
  world.posY[0] = 0;
  world.posX[1] = W;
  world.posY[1] = H;
  world.posX[2] = W;
  world.posY[2] = 0;
  // 40 units crowded into one cell.
  for (let i = 10; i < 50; i++) {
    world.posX[i] = 1000 + nextFloat(rng) * 5;
    world.posY[i] = 1000 + nextFloat(rng) * 5;
  }
  // Absorbed units must not appear in the grid.
  for (let i = 100; i < 120; i++) world.state[i] = STATE_ABSORBED;
  rebuildGrid(world);
  return world;
}

function bruteForce(world: World, x: number, y: number, r: number): number[] {
  const ids: number[] = [];
  for (let i = 0; i < world.capacity; i++) {
    if (world.state[i] === STATE_ABSORBED || world.alive[i] === 0) continue;
    const dx = world.posX[i] - x;
    const dy = world.posY[i] - y;
    if (dx * dx + dy * dy <= r * r) ids.push(i);
  }
  return ids;
}

describe('spatial grid', () => {
  it('queryRadius matches brute force for random points and radii (never truncated)', () => {
    const world = scattered(1);
    const rng = createRng(99);
    const out = new Int32Array(world.capacity);
    for (let q = 0; q < 300; q++) {
      // Includes points outside the arena and radii spanning many cells.
      const x = range(rng, -100, world.arena.width + 100);
      const y = range(rng, -100, world.arena.height + 100);
      const r = q % 10 === 0 ? range(rng, 200, 900) : range(rng, 0, 60);
      const n = queryRadius(world, x, y, r, out);
      const got = Array.from(out.subarray(0, n)).sort((a, b) => a - b);
      expect(got).toEqual(bruteForce(world, x, y, r));
    }
  });

  it('returns every unit of a crowded cell and units on the arena edges', () => {
    const world = scattered(2);
    const out = new Int32Array(world.capacity);
    expect(queryRadius(world, 1002.5, 1002.5, 10, out)).toBeGreaterThanOrEqual(40);
    const corner = Array.from(out.subarray(0, queryRadius(world, 0, 0, 1, out)));
    expect(corner).toContain(0);
    const far = Array.from(
      out.subarray(0, queryRadius(world, world.arena.width, world.arena.height, 1, out)),
    );
    expect(far).toContain(1);
  });

  it('excludes absorbed units and counts the rest', () => {
    const world = scattered(3);
    expect(world.grid.count).toBe(world.capacity - 20);
    for (let i = 100; i < 120; i++) expect(world.grid.cellOf[i]).toBe(-1);
  });

  it('stores each cell in ascending ID order (deterministic layout)', () => {
    const world = scattered(4);
    const { cellStart, cellItems, cols, rows } = world.grid;
    for (let c = 0; c < cols * rows; c++) {
      for (let k = cellStart[c] + 1; k < cellStart[c + 1]; k++) {
        expect(cellItems[k]).toBeGreaterThan(cellItems[k - 1]);
      }
    }
  });

  it('tiles the arena width exactly so mirrored cells line up', () => {
    const world = scattered(5);
    const g = world.grid;
    expect(g.cellSize * g.cols).toBeCloseTo(world.arena.width, 9);
    expect(g.cellSize).toBeGreaterThanOrEqual(world.config.racer.separationRadius);
  });
});
