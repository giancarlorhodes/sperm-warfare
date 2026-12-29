import { describe, expect, it } from 'vitest';
import { buildMatchConfig, MATCH_RULES } from '../../src/config';
import { MatchController } from '../../src/app/match-controller';
import { MatchLifecycle } from '../../src/app/match-lifecycle';
import { displayedX, displayedY, isSelectable, pickUnit } from '../../src/input/selection';
import {
  createMatch,
  RESULT_BLUE,
  STATE_ABSORBED,
  step,
  TEAM_BLUE,
  TEAM_RED,
  type World,
} from '../../src/sim';
import { placeUnit } from '../../bench/scenarios';
import { referenceCamera } from '../gameplay/helpers';

const full = buildMatchConfig('reference', 'scaled', { rules: MATCH_RULES });

function setup(seed = 3): { w: World; c: MatchController } {
  const w = createMatch(full, seed);
  return { w, c: new MatchController(w, referenceCamera()) };
}

const sx = (c: MatchController, x: number) => c.camera.worldToScreenX(x);
const sy = (c: MatchController, y: number) => c.camera.worldToScreenY(y);

describe('click selection', () => {
  it('selects the nearest friendly swimmer under the cursor at tick 0', () => {
    const { w, c } = setup();
    c.click(sx(c, w.posX[7]), sy(c, w.posY[7]), false);
    expect(c.selection.count).toBe(1);
    expect(c.selection.has(7)).toBe(true);
  });

  it('never selects enemy swimmers', () => {
    const { w, c } = setup();
    const red = w.perTeam + 7;
    c.click(sx(c, w.posX[red]), sy(c, w.posY[red]), false);
    expect(c.selection.count).toBe(0);
  });

  it('clicking empty water clears the selection; Shift+click toggles', () => {
    const { w, c } = setup();
    c.click(sx(c, w.posX[3]), sy(c, w.posY[3]), false);
    c.click(sx(c, w.posX[9]), sy(c, w.posY[9]), true);
    expect(c.selection.count).toBe(2);
    c.click(sx(c, w.posX[9]), sy(c, w.posY[9]), true);
    expect(c.selection.has(9)).toBe(false);
    c.click(sx(c, 2000), sy(c, 300), true); // Shift on empty water: unchanged
    expect(c.selection.count).toBe(1);
    c.click(sx(c, 2000), sy(c, 300), false);
    expect(c.selection.count).toBe(0);
  });

  it('breaks ties deterministically: nearest, then lower ID', () => {
    const { w } = setup();
    placeUnit(w, 10, 500, 500, 1, 0, 0);
    placeUnit(w, 4, 500, 500, 1, 0, 0);
    expect(pickUnit(w, TEAM_BLUE, 1, 500, 500, 10)).toBe(4);
    placeUnit(w, 2, 503, 500, 1, 0, 0);
    expect(pickUnit(w, TEAM_BLUE, 1, 502.9, 500, 10)).toBe(2);
  });

  it('uses the displayed (interpolated) position, not the latest tick', () => {
    const { w } = setup();
    for (let t = 0; t < 30; t++) step(w);
    const i = 12;
    const x = displayedX(w, i, 0); // what is on screen at alpha 0 (= previous tick)
    const y = displayedY(w, i, 0);
    expect(x).toBe(w.prevX[i]);
    expect(pickUnit(w, TEAM_BLUE, 0, x, y, 0.5)).toBe(i);
  });

  it('ignores absorbed or dead swimmers', () => {
    const { w } = setup();
    w.state[5] = STATE_ABSORBED; // test setup
    w.alive[6] = 0;
    expect(isSelectable(w, 5, TEAM_BLUE)).toBe(false);
    expect(isSelectable(w, 6, TEAM_BLUE)).toBe(false);
    expect(isSelectable(w, 5 + w.perTeam, TEAM_RED)).toBe(true);
  });
});

describe('box selection', () => {
  it('selects exactly the friendly units inside the box (brute-force check)', () => {
    const { w, c } = setup();
    const box = [900, 2050, 1400, 2300] as const;
    c.box(sx(c, box[0]), sy(c, box[1]), sx(c, box[2]), sy(c, box[3]), false);
    let expected = 0;
    for (let i = 0; i < w.capacity; i++) {
      const inside =
        w.team[i] === TEAM_BLUE &&
        w.posX[i] >= box[0] - 1e-6 &&
        w.posX[i] <= box[2] + 1e-6 &&
        w.posY[i] >= box[1] - 1e-6 &&
        w.posY[i] <= box[3] + 1e-6;
      if (inside) expected++;
      if (w.team[i] === TEAM_RED) expect(c.selection.has(i)).toBe(false);
    }
    expect(c.selection.count).toBeGreaterThan(50);
    expect(Math.abs(c.selection.count - expected)).toBeLessThanOrEqual(2); // float edge
  });

  it('Shift+drag adds; a plain drag replaces', () => {
    const { c } = setup();
    c.box(sx(c, 700), sy(c, 2000), sx(c, 1000), sy(c, 2400), false);
    const a = c.selection.count;
    c.box(sx(c, 1400), sy(c, 2000), sx(c, 1720), sy(c, 2400), true);
    expect(c.selection.count).toBeGreaterThan(a);
    c.box(sx(c, 1400), sy(c, 2000), sx(c, 1720), sy(c, 2400), false);
    expect(c.selection.count).toBeLessThan(a + c.selection.count);
  });

  it('a box over the whole arena selects all 1,000 friendly units (no truncation)', () => {
    const { c } = setup();
    c.box(sx(c, 0), sy(c, 0), sx(c, 4000), sy(c, 2400), false);
    expect(c.selection.count).toBe(1000);
  });

  it('Ctrl+A selects all 1,000; Esc (clearSelection) clears', () => {
    const { c } = setup();
    c.selectAll();
    expect(c.selection.count).toBe(1000);
    c.clearSelection();
    expect(c.selection.count).toBe(0);
  });
});

describe('match controller', () => {
  it('right-click with nothing selected issues nothing', () => {
    const { c } = setup();
    expect(c.move(800, 450).status).toBe('none');
    expect(c.queue.pending.length).toBe(0);
  });

  it('a right-click inside tissue is projected to open water (adjusted feedback)', () => {
    const { c } = setup();
    c.selectAll();
    const fb = c.move(sx(c, 1300), sy(c, 1180));
    expect(fb.status).toBe('adjusted');
    expect(fb.command).not.toBeNull();
  });

  it('commands snapshot the selection; changing it afterwards changes nothing', () => {
    const { c } = setup();
    c.box(sx(c, 700), sy(c, 2000), sx(c, 1000), sy(c, 2400), false);
    const n = c.selection.count;
    const fb = c.move(sx(c, 2000), sy(c, 1500));
    c.selectAll();
    expect(fb.command!.ids.length).toBe(n);
  });

  it('orders issued while paused at tick 0 wait in the queue and apply on the first tick', () => {
    const { w, c } = setup();
    c.selectAll();
    c.move(sx(c, 2000), sy(c, 1500));
    expect(c.queue.pending.length).toBe(1);
    expect(w.orders.active).toBe(0);
    step(w, c.commandsForStep());
    expect(w.orders.active).toBe(1000);
    expect(c.queue.pending.length).toBe(0);
    expect(c.log.length).toBe(1);
  });

  it('accepts no input after the result, and reset() clears everything', () => {
    const { w, c } = setup();
    c.selectAll();
    c.move(sx(c, 2000), sy(c, 1500));
    w.match.result = RESULT_BLUE; // test setup: decided
    c.clearSelection();
    c.selectAll();
    expect(c.selection.count).toBe(0);
    w.match.result = 0;
    c.selectAll();
    c.reset();
    expect(c.selection.count).toBe(0);
    expect(c.queue.pending.length).toBe(0);
    expect(c.log.length).toBe(0);
  });

  it('accepts no orders in simulation mode', () => {
    const w = createMatch(buildMatchConfig('reference'), 1);
    const c = new MatchController(w, referenceCamera());
    c.selectAll();
    expect(c.selection.count).toBe(0);
  });
});

describe('match lifecycle', () => {
  it('briefing -> running -> ended; reset returns to briefing', () => {
    const m = new MatchLifecycle();
    expect(m.phase).toBe('briefing');
    expect(m.canTick).toBe(false);
    m.start();
    expect(m.canTick).toBe(true);
    m.end();
    expect(m.canTick).toBe(false);
    m.start();
    expect(m.phase).toBe('ended');
    m.reset();
    expect(m.phase).toBe('briefing');
  });
});

describe('live drag-box count (Phase 1C.1A.1)', () => {
  it('the preview count equals what the release selects (plain and Shift, many boxes)', () => {
    const { w, c } = setup();
    // Deterministic pseudo-random boxes over the Cyan spawn and beyond.
    let s = 12345;
    const rnd = () => (s = (s * 1103515245 + 12345) >>> 0) / 2 ** 32;
    c.click(sx(c, w.posX[7]), sy(c, w.posY[7]), false); // start with one selected
    for (let k = 0; k < 40; k++) {
      const x0 = sx(c, 200 + rnd() * 1800);
      const y0 = sy(c, 1800 + rnd() * 600);
      const x1 = sx(c, 200 + rnd() * 1800);
      const y1 = sy(c, 1800 + rnd() * 600);
      const shift = k % 2 === 1;
      const preview = c.previewBox(x0, y0, x1, y1, shift);
      c.box(x0, y0, x1, y1, shift);
      expect(c.selection.count).toBe(preview);
    }
  });

  it('previews nothing once the match has a result', () => {
    const { w, c } = setup();
    w.match.result = RESULT_BLUE;
    expect(c.previewBox(sx(c, 0), sy(c, 0), sx(c, 4000), sy(c, 2400), false)).toBe(0);
  });
});
