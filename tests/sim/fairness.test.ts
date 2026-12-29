import { describe, expect, it } from 'vitest';
import { LANE_COUNT } from '../../src/config/arena';
import { buildMatchConfig } from '../../src/config';
import { arrivedCount, createMatch, step, TEAM_BLUE, TEAM_RED } from '../../src/sim';

describe('fairness between the armies', () => {
  it('keeps mirror partners mirrored before the armies meet (60 ticks)', () => {
    const w = createMatch(buildMatchConfig('reference', 'fixed', { perTeam: 200 }), 11);
    const W = w.arena.width;
    let drift = 0;
    for (let t = 0; t < 60; t++) {
      step(w);
      for (let i = 0; i < w.perTeam; i++) {
        const j = w.perTeam + i;
        drift = Math.max(
          drift,
          Math.abs(w.posX[i] - (W - w.posX[j])),
          Math.abs(w.posY[i] - w.posY[j]),
        );
      }
    }
    // Not bit-exact: positions are stored as Float32, and x and W - x round
    // independently; crowd interactions amplify that slightly. 0.1 world
    // units is 2% of a body radius (measured: ~0.04).
    expect(drift).toBeLessThan(0.1);
  });

  it('gives both armies the same mean arrival time over 5 seeds (within 5%)', () => {
    const config = buildMatchConfig('reference', 'fixed', { perTeam: 100 });
    const maxTicks = 80 * config.sim.tickRate;
    for (const seed of [1, 2, 3, 4, 5]) {
      const w = createMatch(config, seed);
      for (let t = 0; t < maxTicks; t++) {
        step(w);
        if (arrivedCount(w, TEAM_BLUE) + arrivedCount(w, TEAM_RED) === w.capacity) break;
      }
      const mean = (team: number) => {
        let sum = 0;
        let n = 0;
        for (let lane = 0; lane < LANE_COUNT; lane++) {
          sum += w.stats.arrivalTickSum[team * LANE_COUNT + lane];
          n += w.stats.arrived[team * LANE_COUNT + lane];
        }
        return sum / n;
      };
      expect(arrivedCount(w, TEAM_BLUE)).toBe(w.perTeam);
      expect(arrivedCount(w, TEAM_RED)).toBe(w.perTeam);
      const blue = mean(TEAM_BLUE);
      const red = mean(TEAM_RED);
      expect(Math.abs(blue - red) / blue).toBeLessThan(0.05);
    }
  });
});
