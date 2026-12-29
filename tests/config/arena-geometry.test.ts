import { describe, expect, it } from 'vitest';
import { LANE_CHANNEL, LANE_COUNT, LANE_FLANK } from '../../src/config/arena';
import { buildMatchConfig, INTERNAL_POPULATIONS } from '../../src/config';
import {
  buildArena,
  isClear,
  obstacleClearance,
  routeLength,
  segmentClearance,
  TEAM_BLUE,
  TEAM_RED,
} from '../../src/sim';

const config = buildMatchConfig('reference');
const arena = buildArena(config.arena);
const W = arena.width;

/** Largest racer radius across presets (scaled sizing only shrinks racers). */
const MAX_RADIUS = config.racer.radius;

function spawnSamples(team: number): [number, number][] {
  const s = arena.spawn[team];
  return [
    [s.x0, s.y0],
    [s.x1, s.y0],
    [s.x0, s.y1],
    [s.x1, s.y1],
    [(s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2],
  ];
}

describe('arena mirror symmetry (by construction)', () => {
  it('mirrors every obstacle circle exactly', () => {
    const [[b0, b1], [r0, r1]] = arena.lobes;
    expect(b1 - b0).toBe(r1 - r0);
    for (let k = 0; k < b1 - b0; k++) {
      expect(arena.obstacleX[r0 + k]).toBe(W - arena.obstacleX[b0 + k]);
      expect(arena.obstacleY[r0 + k]).toBe(arena.obstacleY[b0 + k]);
      expect(arena.obstacleR[r0 + k]).toBe(arena.obstacleR[b0 + k]);
    }
  });

  it('mirrors every lane waypoint and the spawn regions', () => {
    for (let lane = 0; lane < LANE_COUNT; lane++) {
      const blue = arena.lanes[TEAM_BLUE][lane];
      const red = arena.lanes[TEAM_RED][lane];
      expect(red.length).toBe(blue.length);
      blue.forEach((wp, k) => {
        expect(red[k].x).toBe(W - wp.x);
        expect(red[k].y).toBe(wp.y);
        expect(red[k].halfWidth).toBe(wp.halfWidth);
      });
    }
    const b = arena.spawn[TEAM_BLUE];
    const r = arena.spawn[TEAM_RED];
    expect([r.x0, r.x1, r.y0, r.y1]).toEqual([W - b.x1, W - b.x0, b.y0, b.y1]);
  });

  it('places the egg on the centre line in the upper part of the arena', () => {
    expect(arena.eggX).toBe(W / 2);
    expect(arena.eggY).toBeLessThan(arena.height / 3);
  });

  it('places Blue spawn lower-left and Red spawn lower-right', () => {
    const b = arena.spawn[TEAM_BLUE];
    const r = arena.spawn[TEAM_RED];
    expect(b.x1).toBeLessThan(W / 2);
    expect(r.x0).toBeGreaterThan(W / 2);
    expect(b.y0).toBeGreaterThan(arena.height * 0.75);
  });
});

describe('route lengths (actual polylines from spawn through waypoints to the egg)', () => {
  it.each([
    ['Blue', TEAM_BLUE],
    ['Red', TEAM_RED],
  ])(
    '%s: the central channel is genuinely shorter than the flank from every spawn sample',
    (_n, team) => {
      for (const [x, y] of spawnSamples(team)) {
        const channel = routeLength(x, y, arena.lanes[team][LANE_CHANNEL]);
        const flank = routeLength(x, y, arena.lanes[team][LANE_FLANK]);
        expect(channel).toBeLessThanOrEqual(0.9 * flank);
      }
    },
  );

  it('gives Blue and Red identical route lengths from mirrored spawn samples', () => {
    const blue = spawnSamples(TEAM_BLUE);
    for (const [x, y] of blue) {
      for (let lane = 0; lane < LANE_COUNT; lane++) {
        const b = routeLength(x, y, arena.lanes[TEAM_BLUE][lane]);
        const r = routeLength(W - x, y, arena.lanes[TEAM_RED][lane]);
        expect(r).toBeCloseTo(b, 9);
      }
    }
  });

  it('ends every lane at the egg centre', () => {
    for (const team of [TEAM_BLUE, TEAM_RED]) {
      for (const lane of arena.lanes[team]) {
        const last = lane[lane.length - 1];
        expect([last.x, last.y]).toEqual([arena.eggX, arena.eggY]);
      }
    }
  });
});

describe('clearance', () => {
  it('keeps the central channel wider than two racers plus margin', () => {
    let halfWidth = Infinity;
    for (let y = arena.eggY; y <= arena.height; y += 2) {
      halfWidth = Math.min(halfWidth, obstacleClearance(arena, W / 2, y));
    }
    expect(2 * halfWidth).toBeGreaterThanOrEqual(4 * MAX_RADIUS + 20);
  });

  it('keeps every lane (including its lateral spread) clear of obstacles', () => {
    for (const team of [TEAM_BLUE, TEAM_RED]) {
      for (const lane of arena.lanes[team]) {
        for (let k = 0; k < lane.length; k++) {
          const wp = lane[k];
          expect(obstacleClearance(arena, wp.x, wp.y) - wp.halfWidth).toBeGreaterThan(MAX_RADIUS);
          if (k > 0) {
            const prev = lane[k - 1];
            const spread = Math.max(prev.halfWidth, wp.halfWidth);
            expect(segmentClearance(arena, prev.x, prev.y, wp.x, wp.y) - spread).toBeGreaterThan(
              MAX_RADIUS,
            );
          }
        }
      }
    }
  });

  it('has no enclosed free pockets between overlapping obstacle circles', () => {
    // Flood-fill free space from the arena border on a 4-unit grid. Any free
    // cell not reached is an enclosed gap that collision push-out could trap a
    // unit in. Such gaps must be closed with filler circles in config.
    const step = 4;
    const cols = Math.floor(arena.width / step);
    const rows = Math.floor(arena.height / step);
    const free = new Uint8Array(cols * rows);
    const seen = new Uint8Array(cols * rows);
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        free[j * cols + i] =
          obstacleClearance(arena, (i + 0.5) * step, (j + 0.5) * step) > 0 ? 1 : 0;
      }
    }
    const queue = new Int32Array(cols * rows);
    let head = 0;
    let tail = 0;
    const push = (i: number, j: number) => {
      if (i < 0 || j < 0 || i >= cols || j >= rows) return;
      const k = j * cols + i;
      if (free[k] && !seen[k]) {
        seen[k] = 1;
        queue[tail++] = k;
      }
    };
    for (let i = 0; i < cols; i++) {
      push(i, 0);
      push(i, rows - 1);
    }
    for (let j = 0; j < rows; j++) {
      push(0, j);
      push(cols - 1, j);
    }
    while (head < tail) {
      const k = queue[head++];
      const i = k % cols;
      const j = (k - i) / cols;
      push(i + 1, j);
      push(i - 1, j);
      push(i, j + 1);
      push(i, j - 1);
    }
    const enclosed: string[] = [];
    for (let k = 0; k < free.length; k++) {
      if (free[k] && !seen[k])
        enclosed.push(`(${(k % cols) * step}, ${Math.floor(k / cols) * step})`);
    }
    expect(enclosed.slice(0, 5)).toEqual([]);
  });

  it('keeps the egg membrane clear of obstacles', () => {
    expect(obstacleClearance(arena, arena.eggX, arena.eggY)).toBeGreaterThan(arena.membraneRadius);
  });

  it('keeps the spawn regions inside the arena and clear of obstacles', () => {
    for (const team of [TEAM_BLUE, TEAM_RED]) {
      for (const [x, y] of spawnSamples(team)) {
        expect(isClear(arena, x, y, MAX_RADIUS)).toBe(true);
      }
    }
  });

  it('rejects points inside an obstacle, at the crease between overlapping circles, and in walls', () => {
    // Midpoint between the centres of two overlapping lobe circles.
    const mx = (arena.obstacleX[0] + arena.obstacleX[1]) / 2;
    const my = (arena.obstacleY[0] + arena.obstacleY[1]) / 2;
    expect(isClear(arena, mx, my, 1)).toBe(false);
    expect(isClear(arena, arena.obstacleX[0], arena.obstacleY[0], 1)).toBe(false);
    expect(isClear(arena, 2, 1200, 5)).toBe(false);
    expect(isClear(arena, W - 2, 1200, 5)).toBe(false);
    expect(isClear(arena, 2000, 1, 5)).toBe(false);
  });
});

describe('presets', () => {
  it('keeps the internal 1k reference and 5k / 10k benchmark populations', () => {
    const P = INTERNAL_POPULATIONS;
    expect([P.reference.perTeam, P.bench5k.perTeam, P.bench10k.perTeam]).toEqual([
      1000, 5000, 10000,
    ]);
  });

  it('scales racer dimensions only in scaled sizing', () => {
    const scaled = buildMatchConfig('bench10k', 'scaled');
    const fixed = buildMatchConfig('bench10k', 'fixed');
    expect(scaled.racer.radius).toBeCloseTo(
      config.racer.radius * INTERNAL_POPULATIONS.bench10k.racerScale,
    );
    expect(fixed.racer.radius).toBe(config.racer.radius);
    expect(fixed.perTeam).toBe(10000);
  });
});
