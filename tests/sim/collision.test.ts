import { describe, expect, it } from 'vitest';
import { LANE_FLANK } from '../../src/config/arena';
import { buildMatchConfig, type MatchConfig } from '../../src/config';
import {
  createMatch,
  isClear,
  resolveCollisions,
  step,
  STATE_SWIMMING,
  type World,
} from '../../src/sim';
import { integrate } from '../../src/sim/integrate';
import { createRng, range } from '../../src/sim/rng';
import { bottleneckScenario, isolate, placeUnit } from '../../bench/scenarios';

const tiny = buildMatchConfig('reference', 'fixed', { perTeam: 10 });
const R = tiny.racer.radius;
const out = new Float64Array(2);

/** The clearance invariant, allowing for Float32 storage rounding (~2.4e-4 at x ~ 4000). */
function assertInvariant(w: World): void {
  for (let i = 0; i < w.capacity; i++) {
    if (w.alive[i] === 0 || w.state[i] !== STATE_SWIMMING) continue;
    if (!isClear(w.arena, w.posX[i], w.posY[i], R - 5e-4)) {
      throw new Error(
        `unit ${i} violates clearance at tick ${w.tick}: (${w.posX[i]}, ${w.posY[i]})`,
      );
    }
  }
}

describe('collision invariant in play', () => {
  it('holds every tick in the channel bottleneck with zero fallbacks', () => {
    const w = bottleneckScenario(buildMatchConfig('reference', 'fixed', { perTeam: 300 }), 7);
    assertInvariant(w);
    for (let t = 0; t < 450; t++) {
      step(w);
      assertInvariant(w);
    }
    expect(w.stats.totalCollisionFallbacks).toBe(0);
  });

  it('keeps a unit driven into an arena corner inside the walls', () => {
    const w = createMatch(tiny, 1);
    isolate(w, [0]);
    placeUnit(w, 0, R + 1, R + 1, -1, -1, LANE_FLANK);
    w.speed[0] = w.maxSpeed[0];
    for (let t = 0; t < 30; t++) {
      step(w);
      assertInvariant(w);
    }
  });
});

describe('resolveCollisions', () => {
  const arena = createMatch(tiny, 2).arena;

  it('resolves every penetration reachable in one tick from a valid position', () => {
    const rng = createRng(11);
    const maxStep = tiny.racer.speedMax / tiny.sim.tickRate + R; // move + max overlap push
    let tested = 0;
    for (let k = 0; k < 1_000_000 && tested < 1000; k++) {
      const x = range(rng, 0, arena.width);
      const y = range(rng, 0, arena.height);
      if (!isClear(arena, x, y, R)) continue;
      const a = range(rng, -1, 1);
      const b = range(rng, -1, 1);
      const len = Math.hypot(a, b) || 1;
      const s = range(rng, 0, maxStep);
      const qx = x + (a / len) * s;
      const qy = y + (b / len) * s;
      if (isClear(arena, qx, qy, R)) continue;
      tested++;
      const ok = resolveCollisions(
        arena,
        qx,
        qy,
        R,
        -a / len,
        -b / len,
        tiny.sim.collisionIterations,
        out,
      );
      expect(ok).toBe(true);
      expect(isClear(arena, out[0], out[1], R)).toBe(true);
    }
    expect(tested).toBe(1000);
  });

  it('resolves the crease between two overlapping lobe circles', () => {
    // Find a pair of overlapping circles and start just inside both, near
    // where their surfaces meet.
    let found = 0;
    for (let i = 0; i < arena.obstacleX.length; i++) {
      for (let j = i + 1; j < arena.obstacleX.length; j++) {
        const dx = arena.obstacleX[j] - arena.obstacleX[i];
        const dy = arena.obstacleY[j] - arena.obstacleY[i];
        const d = Math.hypot(dx, dy);
        const ri = arena.obstacleR[i];
        const rj = arena.obstacleR[j];
        if (d >= ri + rj || d <= Math.abs(ri - rj)) continue;
        const a = (ri * ri - rj * rj + d * d) / (2 * d);
        const h = Math.sqrt(ri * ri - a * a);
        for (const side of [1, -1]) {
          const cx = arena.obstacleX[i] + (dx / d) * a - (dy / d) * h * side;
          const cy = arena.obstacleY[i] + (dy / d) * a + (dx / d) * h * side;
          // Only creases that open to free space are reachable.
          // (radius -1e-6: the point lies exactly on circles i and j; exclude any third circle.)
          if (!isClear(arena, cx, cy, -1e-6) || !hasFreeNeighbour(cx, cy)) continue;
          found++;
          const ok = resolveCollisions(arena, cx, cy, R, 1, 0, tiny.sim.collisionIterations, out);
          expect(ok).toBe(true);
          expect(isClear(arena, out[0], out[1], R)).toBe(true);
        }
      }
    }
    expect(found).toBeGreaterThan(5);

    function hasFreeNeighbour(x: number, y: number): boolean {
      for (let k = 0; k < 16; k++) {
        const t = (k / 16) * 2 * Math.PI;
        if (isClear(arena, x + Math.cos(t) * 3 * R, y + Math.sin(t) * 3 * R, R)) return true;
      }
      return false;
    }
  });

  it('expels a unit at an obstacle centre using the fallback direction', () => {
    // A circle on the lobe's outer edge: pushing along the outward direction escapes.
    let k = 0;
    for (let i = 1; i < arena.lobes[0][1]; i++) if (arena.obstacleX[i] < arena.obstacleX[k]) k = i;
    const ok = resolveCollisions(arena, arena.obstacleX[k], arena.obstacleY[k], R, -1, 0, 4, out);
    expect(ok).toBe(true);
    expect(isClear(arena, out[0], out[1], R)).toBe(true);
  });

  it('clamps positions outside the walls into the arena, including corners', () => {
    expect(resolveCollisions(arena, -50, -50, R, 1, 0, 4, out)).toBe(true);
    expect([out[0], out[1]]).toEqual([R, R]);
    expect(resolveCollisions(arena, arena.width + 9, arena.height + 9, R, 1, 0, 4, out)).toBe(true);
    expect([out[0], out[1]]).toEqual([arena.width - R, arena.height - R]);
  });

  it('never reports success for a position that is not clear', () => {
    const rng = createRng(12);
    for (let k = 0; k < 5000; k++) {
      const x = range(rng, -50, arena.width + 50);
      const y = range(rng, -50, arena.height + 50);
      const ok = resolveCollisions(arena, x, y, R, 0, 1, 4, out);
      expect(Number.isFinite(out[0]) && Number.isFinite(out[1])).toBe(true);
      expect(ok).toBe(isClear(arena, out[0], out[1], R));
    }
  });
});

describe('collision fallback', () => {
  it('returns an unresolvable unit to its last valid position and counts it', () => {
    // Zero push-out iterations: any penetration is unresolvable.
    // (SIM is 'as const', so the literal type needs a cast for this test-only override.)
    const sim = { ...tiny.sim, collisionIterations: 0 } as unknown as MatchConfig['sim'];
    const strict: MatchConfig = { ...tiny, sim };
    const w = createMatch(strict, 3);
    isolate(w, [0]);
    placeUnit(w, 0, 1200, 2200, 1, 0, LANE_FLANK);
    // Current position inside an obstacle; previous position valid.
    w.posX[0] = w.arena.obstacleX[0];
    w.posY[0] = w.arena.obstacleY[0];
    w.desX[0] = 1;
    w.desY[0] = 0;
    w.desSpeed[0] = 0;
    w.pushX[0] = 0;
    w.pushY[0] = 0;
    integrate(w);
    expect(w.posX[0]).toBe(w.prevX[0]);
    expect(w.posY[0]).toBe(w.prevY[0]);
    expect(w.stats.collisionFallbacks).toBe(1);
    expect(w.stats.totalCollisionFallbacks).toBe(1);
  });
});
