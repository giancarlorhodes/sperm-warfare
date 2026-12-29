import { describe, expect, it } from 'vitest';
import { buildMatchConfig, MATCH_RULES } from '../../src/config';
import { membraneDistance, nearestToMembrane, RaceFeedback } from '../../src/app/race-feedback';
import {
  CMD_MOVE,
  createMatch,
  hashOrders,
  hashWorld,
  ORDER_MOVE,
  STATE_ABSORBED,
  STATE_SWIMMING,
  step,
  TEAM_BLUE,
  TEAM_RED,
  type World,
} from '../../src/sim';
import { placeUnit } from '../../bench/scenarios';

const config = buildMatchConfig('reference', 'scaled', { rules: MATCH_RULES });

/** Brute force: the swimming unit of `team` with the smallest distance (ties: lower ID). */
function bruteNearest(w: World, team: number): number {
  let best = -1;
  let bd = Infinity;
  for (let i = 0; i < w.capacity; i++) {
    if (w.team[i] !== team || !w.alive[i] || w.state[i] !== STATE_SWIMMING) continue;
    const d = Math.hypot(w.posX[i] - w.arena.eggX, w.posY[i] - w.arena.eggY);
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return best;
}

describe('nearest to egg (read-only race feedback)', () => {
  it('matches a brute-force scan through a race, for both armies', () => {
    const w = createMatch(config, 3);
    for (let t = 0; t < 300; t += 60) {
      for (let k = 0; k < 60; k++) step(w);
      for (const team of [TEAM_BLUE, TEAM_RED]) {
        expect(nearestToMembrane(w, team)).toBe(bruteNearest(w, team));
      }
    }
  });

  it('measures to the same circle as the victory rule (0 when touching)', () => {
    const w = createMatch(config, 3);
    const R = w.arena.membraneRadius + w.config.racer.radius;
    placeUnit(w, 5, w.arena.eggX, w.arena.eggY + R + 40, 0, -1, 0);
    expect(membraneDistance(w, 5)).toBeCloseTo(40, 3);
    placeUnit(w, 5, w.arena.eggX, w.arena.eggY + R - 1, 0, -1, 0);
    expect(membraneDistance(w, 5)).toBe(0);
  });

  it('ignores dead and non-swimming units; ties go to the lower ID', () => {
    const w = createMatch(config, 3);
    const y = w.arena.eggY + 400;
    placeUnit(w, 9, w.arena.eggX, y, 0, -1, 0);
    placeUnit(w, 4, w.arena.eggX, y, 0, -1, 0);
    expect(nearestToMembrane(w, TEAM_BLUE)).toBe(4);
    w.alive[4] = 0;
    expect(nearestToMembrane(w, TEAM_BLUE)).toBe(9);
    w.state[9] = STATE_ABSORBED;
    expect(nearestToMembrane(w, TEAM_BLUE)).not.toBe(9);
  });

  it('is mirror-symmetric at tick 0 (Blue i and its Red partner are equally near)', () => {
    const w = createMatch(config, 5);
    const b = nearestToMembrane(w, TEAM_BLUE);
    const r = nearestToMembrane(w, TEAM_RED);
    expect(r).toBe(b + w.perTeam);
    expect(membraneDistance(w, r)).toBeCloseTo(membraneDistance(w, b), 3);
  });

  it('never changes the world (hashes identical before and after)', () => {
    const w = createMatch(config, 7);
    for (let k = 0; k < 90; k++) step(w);
    const before = [hashWorld(w), hashOrders(w)];
    const fb = new RaceFeedback(w.config.orders.maxGroups);
    fb.update(w, TEAM_BLUE);
    nearestToMembrane(w, TEAM_RED);
    expect([hashWorld(w), hashOrders(w)]).toEqual(before);
  });
});

describe('RaceFeedback', () => {
  it('recomputes once per tick and resets on demand', () => {
    const w = createMatch(config, 7);
    const fb = new RaceFeedback(w.config.orders.maxGroups);
    fb.update(w, TEAM_BLUE);
    const v = fb.version;
    fb.update(w, TEAM_BLUE); // same tick: no work
    expect(fb.version).toBe(v);
    step(w);
    fb.update(w, TEAM_BLUE);
    expect(fb.version).toBe(v + 1);
    fb.reset();
    expect(Array.from(fb.nearest)).toEqual([-1, -1]);
    fb.update(w, TEAM_BLUE);
    expect(fb.nearest[TEAM_BLUE]).toBeGreaterThanOrEqual(0);
  });

  it('group centroids equal the brute-force mean of members still under the Move order', () => {
    const w = createMatch(config, 2);
    const ids = Int32Array.from({ length: 60 }, (_, k) => k * 3);
    step(w, [{ tick: 0, seq: 1, team: TEAM_BLUE, kind: CMD_MOVE, ids, x: 2000, y: 1500 }]);
    for (let k = 0; k < 120; k++) step(w);
    const fb = new RaceFeedback(w.config.orders.maxGroups);
    fb.update(w, TEAM_BLUE);
    const g = w.orders.group[ids[0]];
    let n = 0;
    let sx = 0;
    let sy = 0;
    for (let i = 0; i < w.capacity; i++) {
      if (w.orders.order[i] !== ORDER_MOVE || w.orders.group[i] !== g) continue;
      n++;
      sx += w.posX[i];
      sy += w.posY[i];
    }
    expect(n).toBeGreaterThan(0);
    expect(fb.groupCount[g]).toBe(n);
    expect(fb.groupX[g]).toBeCloseTo(sx / n, 6);
    expect(fb.groupY[g]).toBeCloseTo(sy / n, 6);
  });
});
