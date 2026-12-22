/**
 * Uniform spatial grid rebuilt every tick with a counting sort:
 * O(units + cells), allocation-free, and units within each cell are stored in
 * ascending ID order (deterministic). Only swimming/arrived, alive units are
 * inserted; absorbed units are excluded.
 */
import { STATE_ABSORBED, type World } from './world';

export function cellCoord(v: number, cellSize: number, max: number): number {
  const c = Math.floor(v / cellSize);
  return c < 0 ? 0 : c >= max ? max - 1 : c;
}

export function rebuildGrid(world: World): void {
  const g = world.grid;
  const { cols, rows, cellSize, cellStart, cellItems, cellOf, cursor } = g;
  const cells = cols * rows;
  const { posX, posY, alive, state } = world;
  cellStart.fill(0);
  let count = 0;
  for (let i = 0; i < world.capacity; i++) {
    if (alive[i] === 0 || state[i] === STATE_ABSORBED) {
      cellOf[i] = -1;
      continue;
    }
    const c = cellCoord(posY[i], cellSize, rows) * cols + cellCoord(posX[i], cellSize, cols);
    cellOf[i] = c;
    cellStart[c + 1]++;
    count++;
  }
  for (let c = 0; c < cells; c++) {
    cellStart[c + 1] += cellStart[c];
    cursor[c] = cellStart[c];
  }
  for (let i = 0; i < world.capacity; i++) {
    const c = cellOf[i];
    if (c >= 0) cellItems[cursor[c]++] = i;
  }
  g.count = count;
}

/**
 * All grid units whose centre lies within r of (x, y). Never truncated: `out`
 * must be at least world.capacity long. Returns the number of IDs written.
 * Intended for gameplay queries (selection, combat, victory).
 */
export function queryRadius(
  world: World,
  x: number,
  y: number,
  r: number,
  out: Int32Array,
): number {
  const g = world.grid;
  const { cols, rows, cellSize, cellStart, cellItems } = g;
  const x0 = cellCoord(x - r, cellSize, cols);
  const x1 = cellCoord(x + r, cellSize, cols);
  const y0 = cellCoord(y - r, cellSize, rows);
  const y1 = cellCoord(y + r, cellSize, rows);
  const r2 = r * r;
  const { posX, posY } = world;
  let n = 0;
  for (let cy = y0; cy <= y1; cy++) {
    for (let cx = x0; cx <= x1; cx++) {
      const c = cy * cols + cx;
      for (let k = cellStart[c]; k < cellStart[c + 1]; k++) {
        const j = cellItems[k];
        const dx = posX[j] - x;
        const dy = posY[j] - y;
        if (dx * dx + dy * dy <= r2) out[n++] = j;
      }
    }
  }
  return n;
}
