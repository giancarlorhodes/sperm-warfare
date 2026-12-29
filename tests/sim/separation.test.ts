import { describe, expect, it } from 'vitest';
import { LANE_FLANK } from '../../src/config/arena';
import { buildMatchConfig } from '../../src/config';
import {
  createMatch,
  queryRadius,
  rebuildGrid,
  sampleSeparationNeighbors,
  step,
} from '../../src/sim';
import { computeSteering } from '../../src/sim/steering';
import { isolate, mixedBlock, placeUnit } from '../../bench/scenarios';

const tiny = buildMatchConfig('reference', 'fixed', { perTeam: 10 });
const K = tiny.racer.separationNeighborCap;
const CANDIDATE_CAP = tiny.racer.separationCandidateCap;

function dist(w: ReturnType<typeof createMatch>, i: number, j: number): number {
  return Math.hypot(w.posX[i] - w.posX[j], w.posY[i] - w.posY[j]);
}

describe('separation: pairs', () => {
  it('pushes two overlapping units apart to at least body contact distance', () => {
    const w = createMatch(tiny, 1);
    isolate(w, [0, 1]);
    w.laneOffset[0] = w.laneOffset[1] = 0; // both seek the same slot
    placeUnit(w, 0, 1200, 2200, 0, -1, LANE_FLANK);
    placeUnit(w, 1, 1204, 2200, 0, -1, LANE_FLANK);
    for (let t = 0; t < 10; t++) step(w);
    expect(dist(w, 0, 1)).toBeGreaterThanOrEqual(2 * tiny.racer.radius);
  });

  it('separates units at the identical position in exactly opposite directions', () => {
    for (const [a, b] of [
      [0, 1], // same team
      [0, 15], // Blue 0 and Red 5
      [3, 13], // mirror partners
    ]) {
      const w = createMatch(tiny, 2);
      isolate(w, [a, b]);
      placeUnit(w, a, 1500, 2250, 0, -1, LANE_FLANK);
      placeUnit(w, b, 1500, 2250, 0, -1, LANE_FLANK);
      rebuildGrid(w);
      computeSteering(w);
      expect(Math.hypot(w.pushX[a], w.pushY[a])).toBeGreaterThan(0);
      expect(w.pushX[a]).toBe(-w.pushX[b]);
      expect(w.pushY[a]).toBe(-w.pushY[b]);
      for (let t = 0; t < 20; t++) step(w);
      expect(Number.isFinite(w.posX[a] + w.posY[a] + w.posX[b] + w.posY[b])).toBe(true);
      expect(dist(w, a, b)).toBeGreaterThan(tiny.racer.radius);
    }
  });
});

describe('separation: bounded, fair neighbour sampling', () => {
  // 20 x 20 lattice at 5-unit spacing: ~24 true neighbours per unit (> K = 12)
  // and ~80 units in the 3x3 cells (> candidate cap 64), so both caps bind.
  const blockConfig = buildMatchConfig('reference', 'fixed', { perTeam: 200 });
  const block = () => mixedBlock(blockConfig, 5, 10, 20, 5, 2000, 2200);

  it('respects the neighbour and candidate caps and returns the nearest first', () => {
    const w = block();
    rebuildGrid(w);
    const r2 = w.config.racer.separationRadius ** 2;
    for (let i = 0; i < w.capacity; i++) {
      const before = w.stats.candidatesChecked;
      const m = sampleSeparationNeighbors(w, i);
      expect(m).toBeLessThanOrEqual(K);
      expect(w.stats.candidatesChecked - before).toBeLessThanOrEqual(CANDIDATE_CAP);
      const seen = new Set<number>();
      for (let n = 0; n < m; n++) {
        expect(w.nbIdx[n]).not.toBe(i);
        expect(seen.has(w.nbIdx[n])).toBe(false);
        seen.add(w.nbIdx[n]);
        expect(w.nbD2[n]).toBeLessThan(r2);
        if (n > 0) expect(w.nbD2[n]).toBeGreaterThanOrEqual(w.nbD2[n - 1]);
      }
    }
  });

  it('is exact (same set as the uncapped query) when no cap binds', () => {
    const w = createMatch(buildMatchConfig('reference', 'fixed', { perTeam: 200 }), 8);
    rebuildGrid(w);
    const out = new Int32Array(w.capacity);
    const g = w.grid;
    const sepR = w.config.racer.separationRadius;
    let checked = 0;
    for (let i = 0; i < w.capacity; i++) {
      // Candidates available in the 3x3 block of cells around unit i.
      const cx = g.cellOf[i] % g.cols;
      const cy = (g.cellOf[i] - cx) / g.cols;
      let available = -1;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const x = cx + dx;
          const y = cy + dy;
          if (x < 0 || y < 0 || x >= g.cols || y >= g.rows) continue;
          const c = y * g.cols + x;
          available += g.cellStart[c + 1] - g.cellStart[c];
        }
      }
      const exact = Array.from(out.subarray(0, queryRadius(w, w.posX[i], w.posY[i], sepR, out)))
        .filter((j) => j !== i)
        .sort((a, b) => a - b);
      if (available > CANDIDATE_CAP || exact.length > K) continue;
      const m = sampleSeparationNeighbors(w, i);
      expect(Array.from(w.nbIdx.subarray(0, m)).sort((a, b) => a - b)).toEqual(exact);
      checked++;
    }
    expect(checked).toBeGreaterThan(w.capacity / 2);
  });

  it('treats Blue and Red, and low and high IDs, alike under cap pressure', () => {
    const w = block();
    rebuildGrid(w);
    const out = new Int32Array(w.capacity);
    const sepR = w.config.racer.separationRadius;
    const accepted = [0, 0];
    const acceptedOther = [0, 0];
    let accLow = 0;
    let accAll = 0;
    let trueLow = 0;
    let trueAll = 0;
    const lowId = (j: number) => j % w.perTeam < w.perTeam / 2;
    for (let i = 0; i < w.capacity; i++) {
      const m = sampleSeparationNeighbors(w, i);
      for (let n = 0; n < m; n++) {
        const j = w.nbIdx[n];
        accepted[w.team[i]]++;
        if (w.team[j] !== w.team[i]) acceptedOther[w.team[i]]++;
        accAll++;
        if (lowId(j)) accLow++;
      }
      const q = queryRadius(w, w.posX[i], w.posY[i], sepR, out);
      for (let n = 0; n < q; n++) {
        if (out[n] === i) continue;
        trueAll++;
        if (lowId(out[n])) trueLow++;
      }
    }
    expect(accepted[0]).toBe(accepted[1]);
    const otherBlue = acceptedOther[0] / accepted[0];
    const otherRed = acceptedOther[1] / accepted[1];
    expect(Math.abs(otherBlue - otherRed)).toBeLessThan(0.02);
    // Raw first-K scanning would favour low IDs (cells store ascending IDs).
    expect(Math.abs(accLow / accAll - trueLow / trueAll)).toBeLessThan(0.03);
  });

  it('gives both teams the same progress through a dense mixed crowd (100 ticks)', () => {
    const w = block();
    const startY = [0, 0];
    for (let i = 0; i < w.capacity; i++) startY[w.team[i]] += w.posY[i];
    for (let t = 0; t < 100; t++) step(w);
    const progress = [0, 0];
    for (let i = 0; i < w.capacity; i++) progress[w.team[i]] -= w.posY[i];
    const blue = (startY[0] + progress[0]) / w.perTeam;
    const red = (startY[1] + progress[1]) / w.perTeam;
    expect(blue).toBeGreaterThan(100);
    expect(Math.abs(blue - red) / blue).toBeLessThan(0.03);
    expect(w.stats.totalCollisionFallbacks).toBe(0);
  });
});
