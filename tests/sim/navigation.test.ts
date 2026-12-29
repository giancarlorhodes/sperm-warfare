import { describe, expect, it } from 'vitest';
import { LANE_CHANNEL, LANE_COUNT, LANE_FLANK } from '../../src/config/arena';
import { buildMatchConfig } from '../../src/config';
import {
  arrivedCount,
  createMatch,
  isClear,
  step,
  STATE_ABSORBED,
  TEAM_BLUE,
  TEAM_RED,
} from '../../src/sim';
import { isolate, placeUnit } from '../../bench/scenarios';

const tiny = buildMatchConfig('reference', 'fixed', { perTeam: 10 });

function singleUnit(seed: number) {
  const w = createMatch(tiny, seed);
  isolate(w, [0]);
  w.laneOffset[0] = 0;
  const wp = w.arena.lanes[0][LANE_FLANK][0];
  const perpX = -wp.dirY;
  const perpY = wp.dirX;
  return { w, wp, perpX, perpY };
}

describe('waypoint navigation', () => {
  it('advances when the unit reaches its lane slot', () => {
    const { w, wp } = singleUnit(1);
    placeUnit(w, 0, wp.x, wp.y, wp.dirX, wp.dirY, LANE_FLANK, 0);
    step(w);
    expect(w.waypoint[0]).toBe(1);
  });

  it('advances when the unit passes the waypoint plane, even far from the slot', () => {
    const { w, wp, perpX, perpY } = singleUnit(2);
    const x = wp.x + wp.dirX * 20 + perpX * 200;
    const y = wp.y + wp.dirY * 20 + perpY * 200;
    expect(isClear(w.arena, x, y, tiny.racer.radius)).toBe(true);
    placeUnit(w, 0, x, y, wp.dirX, wp.dirY, LANE_FLANK, 0);
    step(w);
    expect(w.waypoint[0]).toBe(1);
  });

  it('does not advance before the plane when far from the slot', () => {
    const { w, wp, perpX, perpY } = singleUnit(3);
    const x = wp.x - wp.dirX * 100 + perpX * 200;
    const y = wp.y - wp.dirY * 100 + perpY * 200;
    expect(isClear(w.arena, x, y, tiny.racer.radius)).toBe(true);
    placeUnit(w, 0, x, y, wp.dirX, wp.dirY, LANE_FLANK, 0);
    step(w);
    expect(w.waypoint[0]).toBe(0);
  });

  it('never advances past the final (egg) waypoint', () => {
    const { w } = singleUnit(4);
    const last = w.arena.lanes[0][LANE_FLANK].length - 1;
    placeUnit(w, 0, 1000, 300, 1, 0, LANE_FLANK, last);
    for (let t = 0; t < 30; t++) step(w);
    expect(w.waypoint[0]).toBe(last);
  });

  it('gives every waypoint a unit direction and ends each lane at the egg', () => {
    const a = createMatch(tiny, 5).arena;
    for (const team of [TEAM_BLUE, TEAM_RED]) {
      for (let lane = 0; lane < LANE_COUNT; lane++) {
        const wps = a.lanes[team][lane];
        for (const wp of wps) expect(Math.hypot(wp.dirX, wp.dirY)).toBeCloseTo(1, 9);
        expect(wps[wps.length - 1].x).toBe(a.eggX);
        expect(wps[wps.length - 1].y).toBe(a.eggY);
      }
    }
  });
});

describe('full race to the egg (orbit bands with absorption overflow)', () => {
  const config = buildMatchConfig('reference', 'fixed', { perTeam: 150 });
  const w = createMatch(config, 6);
  const maxTicks = 60 * config.sim.tickRate;
  let ticks = 0;
  while (ticks < maxTicks && arrivedCount(w, TEAM_BLUE) + arrivedCount(w, TEAM_RED) < w.capacity) {
    step(w);
    ticks++;
  }

  it('gets at least 95% of each army to the egg within 60 s (nobody trapped)', () => {
    expect(arrivedCount(w, TEAM_BLUE)).toBeGreaterThanOrEqual(0.95 * w.perTeam);
    expect(arrivedCount(w, TEAM_RED)).toBeGreaterThanOrEqual(0.95 * w.perTeam);
    expect(w.stats.totalCollisionFallbacks).toBe(0);
  });

  it('uses both routes, with the channel faster on average than the flank', () => {
    const s = w.stats;
    for (const team of [TEAM_BLUE, TEAM_RED]) {
      const ch = team * LANE_COUNT + LANE_CHANNEL;
      const fl = team * LANE_COUNT + LANE_FLANK;
      expect(s.arrived[ch]).toBeGreaterThan(0);
      expect(s.arrived[fl]).toBeGreaterThan(0);
      expect(s.arrivalTickSum[ch] / s.arrived[ch]).toBeLessThan(
        s.arrivalTickSum[fl] / s.arrived[fl],
      );
      expect(s.firstArrivalTick[ch]).toBeLessThanOrEqual(s.lastArrivalTick[ch]);
    }
  });

  it('removes absorbed (overflow) units from movement and the grid', () => {
    let absorbed = 0;
    for (let i = 0; i < w.capacity; i++) {
      if (w.state[i] !== STATE_ABSORBED) continue;
      absorbed++;
      expect(w.speed[i]).toBe(0);
    }
    step(w);
    expect(w.grid.count).toBe(w.capacity - absorbed);
  });
});
