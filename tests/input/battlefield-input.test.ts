import { describe, expect, it } from 'vitest';
import { buildMatchConfig, MATCH_RULES } from '../../src/config';
import { INPUT } from '../../src/config/input';
import { MatchController } from '../../src/app/match-controller';
import { BattlefieldInput, type BattlefieldFeedback } from '../../src/input/battlefield-input';
import { createMatch, resetMatch } from '../../src/sim';
import { referenceCamera } from '../gameplay/helpers';

const config = buildMatchConfig('small', 'scaled', { rules: MATCH_RULES });

function setup() {
  const w = createMatch(config, 5);
  const c = new MatchController(w, referenceCamera());
  const log = { box: [] as (object | null)[], pings: 0, cleared: 0 };
  const feedback: BattlefieldFeedback = {
    setBox: (b) => log.box.push(b),
    ping: () => log.pings++,
    clearPing: () => log.cleared++,
  };
  const input = new BattlefieldInput(c, feedback, INPUT.dragThresholdPx);
  const sx = (x: number) => c.camera.worldToScreenX(x);
  const sy = (y: number) => c.camera.worldToScreenY(y);
  /** The app's restart sequence (main.ts restart()). */
  const restart = () => {
    resetMatch(w, w.seed);
    c.reset();
    input.reset();
  };
  return { w, c, input, log, sx, sy, restart };
}

describe('battlefield input', () => {
  it('a drag over the spawn selects units and shows then hides the box', () => {
    const { c, input, log, sx, sy } = setup();
    expect(input.down(0, sx(300), sy(1950), false)).toBe(true);
    input.move(sx(1800), sy(2380));
    expect(log.box.at(-1)).not.toBeNull();
    expect(input.up(0, sx(1800), sy(2380))).toBe(true);
    expect(log.box.at(-1)).toBeNull();
    expect(c.selection.count).toBeGreaterThan(0);
  });

  it('restart during a drag cancels it: the old release cannot select in the new match', () => {
    const { c, input, log, sx, sy, restart } = setup();
    input.down(0, sx(300), sy(1950), false);
    input.move(sx(1800), sy(2380));
    expect(log.box.at(-1)).not.toBeNull();
    restart();
    expect(log.box.at(-1)).toBeNull(); // drag box removed
    expect(log.cleared).toBe(1); // transient ping cleared
    expect(input.active).toBe(false);
    // The pointer from before the restart is released over the spawn.
    input.move(sx(1900), sy(2390));
    expect(input.up(0, sx(1800), sy(2380))).toBe(false);
    expect(c.selection.count).toBe(0);
    expect(log.box.at(-1)).toBeNull();
  });

  it('restart during a click (no drag yet) also drops the pending click', () => {
    const { w, c, input, sx, sy, restart } = setup();
    input.down(0, sx(w.posX[7]), sy(w.posY[7]), false);
    restart();
    expect(input.up(0, sx(w.posX[7]), sy(w.posY[7]))).toBe(false);
    expect(c.selection.count).toBe(0);
  });

  it('restart while the right button is held issues no order in the new match', () => {
    const { c, input, log, sx, sy, restart } = setup();
    c.selectAll();
    input.down(2, sx(2000), sy(1500), false);
    restart();
    c.selectAll(); // even with a fresh selection, the old right-click is gone
    expect(input.up(2, sx(2000), sy(1500))).toBe(false);
    expect(c.queue.pending.length).toBe(0);
    expect(log.pings).toBe(0);
  });

  it('a fresh gesture after the restart works normally', () => {
    const { c, input, log, sx, sy, restart } = setup();
    input.down(0, sx(300), sy(1950), false);
    restart();
    input.up(0, sx(1800), sy(2380));
    c.selectAll();
    expect(input.down(2, sx(2000), sy(1500), false)).toBe(true);
    expect(input.up(2, sx(2000), sy(1500))).toBe(true);
    expect(c.queue.pending.length).toBe(1);
    expect(log.pings).toBe(1);
  });

  it('pointercancel aborts with no effect', () => {
    const { c, input, sx, sy } = setup();
    input.down(0, sx(300), sy(1950), false);
    input.move(sx(1800), sy(2380));
    input.cancel();
    expect(input.up(0, sx(1800), sy(2380))).toBe(false);
    expect(c.selection.count).toBe(0);
  });
});
