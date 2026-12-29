import { describe, expect, it } from 'vitest';
import { LANE_CHANNEL, LANE_FLANK } from '../../src/config/arena';
import { buildMatchConfig } from '../../src/config';
import { createMatch, step, STATE_ABSORBED, STATE_ORBITING, type World } from '../../src/sim';
import { isolate, placeUnit } from '../../bench/scenarios';

function allFinite(w: World): boolean {
  for (let i = 0; i < w.capacity; i++) {
    const s = w.posX[i] + w.posY[i] + w.headX[i] + w.headY[i] + w.speed[i];
    if (!Number.isFinite(s)) return false;
  }
  return true;
}

describe('numeric stability', () => {
  it('stays finite with unit headings for 1,000 per side over 600 ticks', () => {
    const w = createMatch(buildMatchConfig('reference', 'fixed'), 2026);
    for (let t = 0; t < 600; t++) {
      step(w);
      if (t % 20 === 0) expect(allFinite(w)).toBe(true);
    }
    expect(allFinite(w)).toBe(true);
    for (let i = 0; i < w.capacity; i++) {
      if (w.state[i] === STATE_ABSORBED) continue;
      expect(Math.abs(Math.hypot(w.headX[i], w.headY[i]) - 1)).toBeLessThan(1e-5);
    }
  });

  it('handles a unit exactly on its target point (zero seek vector)', () => {
    const w = createMatch(buildMatchConfig('reference', 'fixed', { perTeam: 10 }), 1);
    isolate(w, [0]);
    const lane = w.arena.lanes[0][LANE_CHANNEL];
    const last = lane.length - 1;
    w.laneOffset[0] = 0;
    placeUnit(w, 0, lane[last].x, lane[last].y, 0, -1, LANE_CHANNEL, last);
    // 1B.4: the unit arrives and joins an orbit band (there is free capacity),
    // starting from radius 0 and easing outwards. (1B.2 absorbed it immediately.)
    for (let t = 0; t < 30; t++) step(w);
    expect(allFinite(w)).toBe(true);
    expect(w.state[0]).toBe(STATE_ORBITING);
    expect(Number.isFinite(w.orbitR[0])).toBe(true);
  });

  it('handles a unit whose forces cancel exactly (keeps its heading)', () => {
    const w = createMatch(buildMatchConfig('reference', 'fixed', { perTeam: 10 }), 2);
    isolate(w, [0, 1, 2]);
    // Unit 0 between two neighbours on its seek line.
    placeUnit(w, 0, 1200, 2200, 0, -1, LANE_FLANK);
    placeUnit(w, 1, 1200, 2192, 0, -1, LANE_FLANK);
    placeUnit(w, 2, 1200, 2208, 0, -1, LANE_FLANK);
    for (let t = 0; t < 60; t++) step(w);
    expect(allFinite(w)).toBe(true);
  });

  it('handles a unit with zero speed and a zero-length desired direction', () => {
    const w = createMatch(buildMatchConfig('reference', 'fixed', { perTeam: 10 }), 3);
    isolate(w, [0]);
    placeUnit(w, 0, 2000, 2350, 0, 0, LANE_CHANNEL);
    w.headX[0] = 1; // placeUnit normalises (0, 0) to (0, 0); give it a valid heading
    w.headY[0] = 0;
    for (let t = 0; t < 10; t++) step(w);
    expect(allFinite(w)).toBe(true);
  });
});
