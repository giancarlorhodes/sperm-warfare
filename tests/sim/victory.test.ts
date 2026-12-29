import { describe, expect, it } from 'vitest';
import { buildMatchConfig, MATCH_RULES } from '../../src/config';
import {
  contactRadius,
  createMatch,
  hashWorld,
  isClear,
  REASON_CONTACT,
  REASON_NO_RACERS,
  REASON_TIME_LIMIT,
  resetMatch,
  RESULT_BLUE,
  RESULT_DRAW,
  RESULT_NONE,
  RESULT_RED,
  segmentTouchesCircle,
  STATE_SWIMMING,
  step,
  type World,
} from '../../src/sim';
import { mirrorPlacements, placeUnit } from '../../bench/scenarios';

const config = buildMatchConfig('reference', 'scaled', { rules: MATCH_RULES, perTeam: 40 });

/** Parks every unit far from the egg, at rest, facing down (test setup). */
function park(w: World): void {
  for (let i = 0; i < w.perTeam; i++) placeUnit(w, i, 300 + i * 9, 2300, 0, 1, 0, 0);
  mirrorPlacements(w);
}

describe('swept contact test', () => {
  const c = { x: 0, y: 0, r: 10 };
  it('detects direct hits, grazing passes and starting inside; rejects near misses', () => {
    expect(segmentTouchesCircle(-20, 0, -5, 0, c.x, c.y, c.r)).toBe(true); // ends inside
    expect(segmentTouchesCircle(-20, 10, 20, 10, c.x, c.y, c.r)).toBe(true); // tangent graze
    expect(segmentTouchesCircle(-20, 9, 20, 9, c.x, c.y, c.r)).toBe(true); // crosses, ends outside
    expect(segmentTouchesCircle(-20, 10.01, 20, 10.01, c.x, c.y, c.r)).toBe(false); // near miss
    expect(segmentTouchesCircle(1, 1, 2, 2, c.x, c.y, c.r)).toBe(true); // starts inside
    expect(segmentTouchesCircle(30, 0, 30, 0, c.x, c.y, c.r)).toBe(false); // stationary outside
  });

  it('the contact disc plus one step lies in open water (no contact through tissue)', () => {
    const w = createMatch(config, 1);
    const reach = contactRadius(w) + 2 * w.config.racer.radius + 10;
    expect(isClear(w.arena, w.arena.eggX, w.arena.eggY, reach)).toBe(true);
  });
});

describe('competitive victory', () => {
  const near = (w: World) => w.arena.eggY + contactRadius(w) + 2; // just below the contact radius

  it('Cyan touching first is a victory; the world then freezes', () => {
    const w = createMatch(config, 1);
    park(w);
    placeUnit(w, 0, w.arena.eggX - 30, near(w), 0, -1, 0, 3);
    for (let t = 0; t < 60 && w.match.result === RESULT_NONE; t++) step(w);
    expect(w.match.result).toBe(RESULT_BLUE);
    expect(w.match.reason).toBe(REASON_CONTACT);
    expect(w.match.contactUnit[0]).toBe(0);
    const frozen = hashWorld(w);
    const tick = w.tick;
    step(w);
    expect(w.tick).toBe(tick);
    expect(hashWorld(w)).toBe(frozen);
  });

  it('Amber touching first is a defeat', () => {
    const w = createMatch(config, 1);
    park(w);
    placeUnit(w, w.perTeam, w.arena.eggX + 30, near(w), 0, -1, 0, 3);
    for (let t = 0; t < 60 && w.match.result === RESULT_NONE; t++) step(w);
    expect(w.match.result).toBe(RESULT_RED);
  });

  it('both teams touching on the same tick is a draw', () => {
    const w = createMatch(config, 1);
    park(w);
    placeUnit(w, 0, w.arena.eggX - 30, near(w), 0, -1, 0, 3);
    mirrorPlacements(w);
    for (let t = 0; t < 60 && w.match.result === RESULT_NONE; t++) step(w);
    expect(w.match.result).toBe(RESULT_DRAW);
    expect(w.match.reason).toBe(REASON_CONTACT);
    expect(w.match.contacts[0]).toBeGreaterThan(0);
    expect(w.match.contacts[1]).toBeGreaterThan(0);
  });

  it('a unit already inside the contact radius counts on the first tick', () => {
    const w = createMatch(config, 1);
    park(w);
    placeUnit(w, 0, w.arena.eggX, w.arena.eggY + 100, 0, 1, 0, 3);
    step(w);
    expect(w.match.result).toBe(RESULT_BLUE);
    expect(w.match.resultTick).toBe(1);
  });

  it('the demonstration arrival zone (237 wu) does not end a competitive match, and nothing orbits', () => {
    const w = createMatch(config, 1);
    park(w);
    // Inside the demo zone but outside the membrane contact radius, moving sideways.
    placeUnit(w, 0, w.arena.eggX - 220, w.arena.eggY, 0, -1, 0, 3);
    step(w);
    expect(w.match.result).toBe(RESULT_NONE);
    expect(w.state[0]).toBe(STATE_SWIMMING);
    expect(w.stats.orbiting[0] + w.stats.absorbed[0]).toBe(0);
  });

  it('no living racers on either team is a draw', () => {
    const w = createMatch(config, 1);
    w.alive.fill(0);
    step(w);
    expect(w.match.result).toBe(RESULT_DRAW);
    expect(w.match.reason).toBe(REASON_NO_RACERS);
  });

  it('the time limit ends the match in a draw', () => {
    const w = createMatch(config, 1);
    park(w);
    (w as { config: typeof w.config }).config = {
      ...w.config,
      rules: { ...w.config.rules, timeLimitSeconds: 1 },
    };
    for (let t = 0; t < 40 && w.match.result === RESULT_NONE; t++) step(w);
    expect(w.match.result).toBe(RESULT_DRAW);
    expect(w.match.reason).toBe(REASON_TIME_LIMIT);
    expect(w.match.resultTick).toBe(30);
  });

  it('restart clears the result', () => {
    const w = createMatch(config, 1);
    w.alive.fill(0);
    step(w);
    resetMatch(w, 1);
    expect(w.match.result).toBe(RESULT_NONE);
    expect(w.match.resultTick).toBe(-1);
  });

  it('an untouched default race ends in membrane contact, deterministically', () => {
    const full = buildMatchConfig('reference', 'scaled', { rules: MATCH_RULES });
    const run = () => {
      const w = createMatch(full, 20261221);
      while (w.match.result === RESULT_NONE && w.tick < 2000) step(w);
      return [w.match.result, w.match.resultTick, hashWorld(w)];
    };
    const a = run();
    expect(a[0]).toBe(RESULT_DRAW);
    expect(run()).toEqual(a);
  });
});
