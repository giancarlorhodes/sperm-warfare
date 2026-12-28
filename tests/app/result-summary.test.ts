import { describe, expect, it } from 'vitest';
import { clockText, describeSwimmer, summarizeResult } from '../../src/app/result-summary';
import {
  createMatch,
  ORDER_MOVE,
  ORDER_RECOVER,
  REASON_CONTACT,
  REASON_NO_RACERS,
  REASON_TIME_LIMIT,
  RESULT_BLUE,
  RESULT_DRAW,
  TEAM_BLUE,
  TEAM_RED,
} from '../../src/sim';
import { dragWorldBox, matchConfig, play, rightClickWorld } from '../gameplay/helpers';

const SEED = 20261221;
const text = (lines: readonly string[]) => lines.join('\n');
/** Wording that would claim causation or an unmeasured margin. */
const FORBIDDEN = /because|won by|thanks to|caused|margin|ahead by|seconds? (ahead|behind)/i;

describe('result summary (frozen state; facts, not causes)', () => {
  it('G2 victory: who touched first, the swimmer, its order history and the opponent distance', () => {
    const r = play(SEED, (c, cam) => {
      dragWorldBox(c, cam, 1300, 2000, 1720, 2360);
      rightClickWorld(c, cam, 2000, 1500);
    });
    const v = summarizeResult(r.world, TEAM_BLUE, r.controller.log.length, true)!;
    expect(v.outcome).toBe('victory');
    expect(v.title).toBe('VICTORY');
    const t = text(v.lines);
    expect(t).toContain('Cyan touched the egg membrane first.');
    const i = r.world.match.contactUnit[TEAM_BLUE];
    expect(t).toContain(`Cyan swimmer #${i}`);
    // The winner received the order at 0:00.0 and was swimming on its own at the finish.
    expect(t).toContain('received your Move order at 0:00.0, then swam on its own via the');
    expect(t).toMatch(/Nearest Amber swimmer at the finish: \d{1,3}(,\d{3})* wu from the membrane/);
    expect(t).toContain('Finish: 0:13.7 simulated (tick 410).');
    expect(t).toContain('Orders given 1');
    expect(t).not.toMatch(FORBIDDEN);
  });

  it('G3 defeat: Amber touched first, autonomous, with its lane', () => {
    const r = play(SEED, (c, cam) => {
      c.selectAll();
      rightClickWorld(c, cam, 330, 1300);
    });
    const v = summarizeResult(r.world, TEAM_BLUE, 1, true)!;
    expect(v.outcome).toBe('defeat');
    const t = text(v.lines);
    expect(t).toContain('Amber touched the egg membrane first.');
    expect(t).toMatch(/Amber swimmer #\d+ swam on its own via the (central channel|outer flank)\./);
    // Shared formatter: whole wu with thousands separators (G3: about 1,042 wu).
    expect(t).toMatch(/Nearest Cyan swimmer at the finish: \d{1,3}(,\d{3})* wu/);
    expect(t).not.toMatch(FORBIDDEN);
  });

  it('G1 draw: same-tick contact names both swimmers and no winner distance', () => {
    const r = play(SEED);
    const v = summarizeResult(r.world, TEAM_BLUE, 0, true)!;
    expect(v.outcome).toBe('draw');
    const t = text(v.lines);
    expect(t).toContain('Both armies touched the egg membrane on the same simulation tick.');
    expect(t).toMatch(/Cyan swimmer #\d+ swam on its own via the central channel, with no order\./);
    expect(t).toMatch(/Amber swimmer #\d+ swam on its own/);
    expect(t).not.toContain('Nearest');
    expect(t).not.toMatch(FORBIDDEN);
  });

  it('explains the other draw reasons', () => {
    const w = createMatch(matchConfig(100), 1);
    w.match.result = RESULT_DRAW;
    w.match.reason = REASON_NO_RACERS;
    expect(text(summarizeResult(w, TEAM_BLUE, 0, true)!.lines)).toContain(
      'Neither army had a swimmer left',
    );
    w.match.reason = REASON_TIME_LIMIT;
    expect(text(summarizeResult(w, TEAM_BLUE, 0, true)!.lines)).toContain(
      'Time limit (5:00.0 simulated) reached with no contact.',
    );
  });

  it('describes each order history accurately', () => {
    const w = createMatch(matchConfig(100), 1);
    const i = 3;
    expect(describeSwimmer(w, i, TEAM_BLUE)).toMatch(/with no order\.$/);
    w.orders.orderedSince[i] = 45;
    w.orders.order[i] = ORDER_MOVE;
    expect(describeSwimmer(w, i, TEAM_BLUE)).toBe(
      `Cyan swimmer #${i} was following your Move order (issued at 0:01.5).`,
    );
    w.orders.order[i] = ORDER_RECOVER;
    expect(describeSwimmer(w, i, TEAM_BLUE)).toContain(
      'swimming clear of tissue after your Move order',
    );
    w.orders.order[i] = 0;
    expect(describeSwimmer(w, i, TEAM_BLUE)).toContain(
      'received your Move order at 0:01.5, then swam',
    );
    // Lane only appears when the swimmer was on its own.
    w.orders.order[i] = ORDER_MOVE;
    expect(describeSwimmer(w, i, TEAM_BLUE)).not.toMatch(/channel|flank/);
    // Amber never receives player orders.
    expect(describeSwimmer(w, w.perTeam + 2, TEAM_BLUE)).toMatch(
      /^Amber swimmer #\d+ swam on its own/,
    );
  });

  it('flags an incomplete command log and returns null while the match is running', () => {
    const w = createMatch(matchConfig(100), 1);
    expect(summarizeResult(w, TEAM_BLUE, 0, true)).toBeNull();
    w.match.result = RESULT_BLUE;
    w.match.reason = REASON_CONTACT;
    w.match.contactUnit[TEAM_BLUE] = 0;
    w.match.contactUnit[TEAM_RED] = -1;
    expect(text(summarizeResult(w, TEAM_BLUE, 5000, false)!.lines)).toContain('Orders given 5000+');
  });

  it('formats simulated time as m:ss.s', () => {
    expect(clockText(0, 30)).toBe('0:00.0');
    expect(clockText(410, 30)).toBe('0:13.7');
    expect(clockText(9000, 30)).toBe('5:00.0');
  });
});
