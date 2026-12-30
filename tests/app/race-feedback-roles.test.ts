/**
 * Phase 1C.1A.3 Corrective Checkpoint A.1 (Codex review A6): race feedback
 * uses the simulation's victory eligibility, so a Blocker or morphing unit is
 * never reported as the swimmer nearest to the egg.
 */
import { describe, expect, it } from 'vitest';
import { buildMatchConfig, MATCH_RULES } from '../../src/config';
import { LANE_CHANNEL } from '../../src/config/arena';
import { nearestToMembrane } from '../../src/app/race-feedback';
import { summarizeResult } from '../../src/app/result-summary';
import { CMD_MORPH, createMatch, REASON_CONTACT, RESULT_RED, step, TEAM_BLUE } from '../../src/sim';
import { placeUnit } from '../../bench/scenarios';

const config = buildMatchConfig('tactical', 'scaled', { rules: MATCH_RULES });

describe('A6: role-aware nearest swimmer', () => {
  it('a closer Blocker or morphing unit is never the nearest swimmer', () => {
    const w = createMatch(config, 3);
    placeUnit(w, 0, w.arena.eggX, w.arena.eggY + 420, 0, -1, LANE_CHANNEL, 2);
    step(w, [
      { tick: 0, seq: 1, team: TEAM_BLUE, kind: CMD_MORPH, ids: Int32Array.of(0), x: 0, y: 0 },
    ]);
    expect(w.roles.morphing[0]).toBe(1);
    expect(nearestToMembrane(w, TEAM_BLUE)).not.toBe(0);
    for (let t = 0; t < 31; t++) step(w);
    expect(w.roles.role[0]).toBe(1);
    expect(nearestToMembrane(w, TEAM_BLUE)).not.toBe(0);
  });
});

describe('A6: no eligible leader and the result summary', () => {
  it('returns -1 when the only swimmers are specialists, and the summary says so', () => {
    const w = createMatch(config, 4);
    // Every Blue unit except unit 0 is out of the race; unit 0 becomes a Blocker.
    for (let i = 1; i < w.perTeam; i++) w.alive[i] = 0;
    step(w, [
      { tick: 0, seq: 1, team: TEAM_BLUE, kind: CMD_MORPH, ids: Int32Array.of(0), x: 0, y: 0 },
    ]);
    expect(w.roles.morphing[0]).toBe(1);
    expect(nearestToMembrane(w, TEAM_BLUE)).toBe(-1);
    // Red wins by contact; the loser line reports no eligible Cyan Racer.
    w.match.result = RESULT_RED;
    w.match.reason = REASON_CONTACT;
    const view = summarizeResult(w, TEAM_BLUE, 0, true);
    expect(view?.lines).toContain('No eligible Cyan Racers were left.');
  });

  it('all-Racer matches keep their text (the eligible nearest swimmer is the nearest swimmer)', () => {
    const w = createMatch(config, 5);
    for (let t = 0; t < 120; t++) step(w);
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < w.perTeam; i++) {
      if (w.state[i] !== 0 || w.alive[i] === 0) continue;
      const d = Math.hypot(w.posX[i] - w.arena.eggX, w.posY[i] - w.arena.eggY);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    expect(nearestToMembrane(w, TEAM_BLUE)).toBe(best);
  });
});
