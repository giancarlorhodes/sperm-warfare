/**
 * Checkpoint A acceptance gate (R1): real, human-achievable command sequences
 * through the production selection and command pipeline change the outcome.
 * No test writes lane, waypoint, position, velocity or other simulation state.
 *
 * Reference (seed 20261221, 1,000 per army, viewport 1600x900, insets 70/70):
 *   G1 untouched                           -> DRAW, both armies touch at tick 418
 *   G2 drag world (1300,2000)-(1720,2360)  -> selects the right part of the Cyan
 *      spawn; right-click world (2000,1500) (mid-channel); tick 0; Space
 *                                          -> VICTORY at tick 410 (Amber would
 *                                             touch at 419: headless analysis)
 *   G3 Ctrl+A, right-click world (330,1300) (far-left flank) -> DEFEAT (Amber 418)
 */
import { describe, expect, it } from 'vitest';
import type { MatchController } from '../../src/app/match-controller';
import type { Camera } from '../../src/render/camera';
import { RESULT_BLUE, RESULT_DRAW, RESULT_RED } from '../../src/sim';
import { dragWorldBox, firstContacts, play, rightClickWorld } from './helpers';

const SEED = 20261221;
const SEEDS = [20261221, 1, 2, 3, 4, 5, 6, 7];

const g2 = (c: MatchController, cam: Camera): void => {
  dragWorldBox(c, cam, 1300, 2000, 1720, 2360);
  rightClickWorld(c, cam, 2000, 1500);
};

describe('Checkpoint A gate: player commands decide the race', () => {
  it('G1: an untouched match is a same-tick draw', () => {
    const r = play(SEED);
    expect(r.result).toBe(RESULT_DRAW);
    expect(r.resultTick).toBe(418);
    expect(Array.from(r.world.match.contacts).every((n) => n > 0)).toBe(true);
  });

  it('G2: box-select the right of the spawn and right-click mid-channel wins', () => {
    const r = play(SEED, g2);
    expect(r.selected).toBeGreaterThan(200);
    expect(r.controller.log.length).toBe(1);
    expect(r.result).toBe(RESULT_BLUE);
    expect(r.resultTick).toBe(410);
    const [blue, red] = firstContacts(r);
    expect(blue).toBe(410);
    expect(red).toBeGreaterThan(blue);
  });

  it('G2 is robust: it wins on at least 6 of the 8 probe seeds (measured 8/8)', () => {
    const wins = SEEDS.filter((s) => play(s, g2).result === RESULT_BLUE).length;
    expect(wins).toBeGreaterThanOrEqual(6);
  });

  it('G3: sending the whole army to the far flank loses', () => {
    const r = play(SEED, (c, cam) => {
      c.selectAll();
      rightClickWorld(c, cam, 330, 1300);
    });
    expect(r.selected).toBe(1000);
    expect(r.result).toBe(RESULT_RED);
    expect(r.resultTick).toBe(418);
  });
});
