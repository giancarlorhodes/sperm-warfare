import { describe, expect, it } from 'vitest';
import { LANE_FLANK } from '../../src/config/arena';
import { buildMatchConfig } from '../../src/config';
import {
  createMatch,
  obstacleClearance,
  polyCos,
  polySin,
  step,
  STATE_SWIMMING,
} from '../../src/sim';
import { valueNoise1D } from '../../src/sim/noise';
import { isolate, placeUnit } from '../../bench/scenarios';

const config = buildMatchConfig('reference', 'fixed', { perTeam: 200 });
const racer = config.racer;
const dt = 1 / config.sim.tickRate;

describe('per-unit traits', () => {
  const w = createMatch(config, 3);

  it('samples speed, turn rate and wander per unit within the configured ranges', () => {
    let minS = Infinity;
    let maxS = -Infinity;
    const cMin = polyCos(racer.turnRateMax / config.sim.tickRate);
    const cMax = polyCos(racer.turnRateMin / config.sim.tickRate);
    for (let i = 0; i < w.capacity; i++) {
      expect(w.maxSpeed[i]).toBeGreaterThanOrEqual(racer.speedMin);
      expect(w.maxSpeed[i]).toBeLessThanOrEqual(racer.speedMax);
      expect(w.turnC[i]).toBeGreaterThanOrEqual(Math.fround(cMin) - 1e-7);
      expect(w.turnC[i]).toBeLessThanOrEqual(Math.fround(cMax) + 1e-7);
      expect(w.wanderAmp[i]).toBeGreaterThanOrEqual(Math.fround(racer.wanderMin) - 1e-7);
      expect(w.wanderAmp[i]).toBeLessThanOrEqual(Math.fround(racer.wanderMax) + 1e-7);
      minS = Math.min(minS, w.maxSpeed[i]);
      maxS = Math.max(maxS, w.maxSpeed[i]);
    }
    // Real variation, not a constant (avoids rigid, synchronised movement).
    expect(maxS - minS).toBeGreaterThan(0.8 * (racer.speedMax - racer.speedMin));
  });

  it('polynomial cos/sin match Math.cos/sin for per-tick turn angles', () => {
    const maxTheta = racer.turnRateMax / config.sim.tickRate;
    for (let t = 0; t <= maxTheta + 0.01; t += 0.001) {
      expect(Math.abs(polyCos(t) - Math.cos(t))).toBeLessThan(1e-9);
      expect(Math.abs(polySin(t) - Math.sin(t))).toBeLessThan(1e-9);
    }
  });

  it('wander noise is smooth, bounded and differs between units', () => {
    let maxStep = 0;
    let differ = 0;
    for (let k = 1; k <= 50; k++) {
      for (let t = 0; t < 10; t += 0.01) {
        const a = valueNoise1D(k * 7919, t);
        const b = valueNoise1D(k * 7919, t + 0.01);
        expect(Math.abs(a)).toBeLessThanOrEqual(1);
        maxStep = Math.max(maxStep, Math.abs(b - a));
      }
      if (Math.abs(valueNoise1D(k * 7919, 3.3) - valueNoise1D((k + 1) * 7919, 3.3)) > 0.05)
        differ++;
    }
    expect(maxStep).toBeLessThan(0.04); // continuous: no jumps between ticks
    expect(differ).toBeGreaterThan(40); // desynchronised between units
  });
});

describe('kinematics over a full run', () => {
  // 240 ticks with per-unit assertions on every unit: slower than Vitest's 5 s default on some machines.
  it(
    'respects max speed, acceleration, turn rate, unit heading and no sideways slide',
    { timeout: 30_000 },
    () => {
      const w = createMatch(config, 4);
      const prevSpeed = new Float32Array(w.capacity);
      const wasSwimming = new Uint8Array(w.capacity);
      let lateralChecked = 0;
      for (let t = 0; t < 240; t++) {
        prevSpeed.set(w.speed);
        for (let i = 0; i < w.capacity; i++) wasSwimming[i] = w.state[i] === STATE_SWIMMING ? 1 : 0;
        const fallbacksBefore = w.stats.totalCollisionFallbacks;
        step(w);
        expect(w.stats.totalCollisionFallbacks).toBe(fallbacksBefore);
        for (let i = 0; i < w.capacity; i++) {
          if (!wasSwimming[i] || w.state[i] !== STATE_SWIMMING) continue;
          const v = w.speed[i];
          expect(v).toBeLessThanOrEqual(w.maxSpeed[i] + 1e-3);
          expect(v).toBeGreaterThanOrEqual(0);
          const dv = v - prevSpeed[i];
          expect(dv).toBeLessThanOrEqual(racer.accel * dt + 1e-3);
          expect(-dv).toBeLessThanOrEqual(racer.decel * dt + 1e-3);
          const hx = w.headX[i];
          const hy = w.headY[i];
          expect(Math.abs(Math.hypot(hx, hy) - 1)).toBeLessThan(1e-5);
          // Turned by at most the per-tick turn angle.
          expect(hx * w.prevHeadX[i] + hy * w.prevHeadY[i]).toBeGreaterThanOrEqual(
            w.turnC[i] - 1e-5,
          );
          // Away from obstacles and walls (no push-out), sideways motion is
          // only the bounded overlap push (<= one body radius).
          const x0 = w.prevX[i];
          const y0 = w.prevY[i];
          const free = (x: number, y: number) =>
            obstacleClearance(w.arena, x, y) > racer.radius + 20 &&
            x > 30 &&
            y > 30 &&
            x < w.arena.width - 30 &&
            y < w.arena.height - 30;
          if (free(x0, y0) && free(w.posX[i], w.posY[i])) {
            const lateral = Math.abs((w.posX[i] - x0) * hy - (w.posY[i] - y0) * hx);
            expect(lateral).toBeLessThanOrEqual(racer.radius + 1e-3);
            lateralChecked++;
          }
        }
      }
      expect(lateralChecked).toBeGreaterThan(10_000);
    },
  );
});

describe('turning and acceleration of a single unit', () => {
  it('turns by exactly the per-tick limit when asked to reverse (no snap)', () => {
    const w = createMatch(buildMatchConfig('reference', 'fixed', { perTeam: 10 }), 5);
    isolate(w, [0]);
    const wp = w.arena.lanes[0][LANE_FLANK][0];
    // Face directly away from the first waypoint.
    placeUnit(w, 0, 1200, 2200, 1200 - wp.x, 2200 - wp.y, LANE_FLANK);
    const hx = w.headX[0];
    const hy = w.headY[0];
    step(w);
    expect(Math.abs(w.headX[0] * hx + w.headY[0] * hy - w.turnC[0])).toBeLessThan(1e-5);
  });

  it('accelerates smoothly from rest', () => {
    const w = createMatch(buildMatchConfig('reference', 'fixed', { perTeam: 10 }), 6);
    isolate(w, [0]);
    const wp = w.arena.lanes[0][LANE_FLANK][0];
    placeUnit(w, 0, 1200, 2200, wp.x - 1200, wp.y - 2200, LANE_FLANK);
    step(w);
    expect(w.speed[0]).toBeCloseTo(racer.accel * dt, 4);
    let last = w.speed[0];
    for (let t = 0; t < 20; t++) {
      step(w);
      expect(w.speed[0]).toBeGreaterThanOrEqual(last - 1e-4);
      last = w.speed[0];
    }
    expect(last).toBeGreaterThan(0.5 * w.maxSpeed[0]);
  });
});
