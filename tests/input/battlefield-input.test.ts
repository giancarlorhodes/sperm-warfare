import { describe, expect, it } from 'vitest';
import { buildMatchConfig, MATCH_RULES } from '../../src/config';
import { INPUT } from '../../src/config/input';
import { MatchController } from '../../src/app/match-controller';
import { BattlefieldInput, type BattlefieldFeedback } from '../../src/input/battlefield-input';
import { createMatch, resetMatch, step } from '../../src/sim';
import { referenceCamera } from '../gameplay/helpers';

const config = buildMatchConfig('reference', 'scaled', { rules: MATCH_RULES });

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

describe('battlefield input: live count', () => {
  it('the drag box carries the count a release would select', () => {
    const { c, input, log, sx, sy } = setup();
    input.down(0, sx(300), sy(1950), false);
    input.move(sx(1800), sy(2380));
    const box = log.box.at(-1) as { count: number };
    expect(box.count).toBeGreaterThan(0);
    input.up(0, sx(1800), sy(2380));
    expect(c.selection.count).toBe(box.count);
  });
});

describe('battlefield input: live count with a stationary pointer', () => {
  it('regression: the count follows swimmers moving under a still pointer (G2 box, seed 20261221)', () => {
    const w = createMatch(config, 20261221);
    const c = new MatchController(w, referenceCamera());
    const boxes: ({ count: number } | null)[] = [];
    const input = new BattlefieldInput(
      c,
      { setBox: (b) => boxes.push(b), ping: () => {}, clearPing: () => {} },
      INPUT.dragThresholdPx,
    );
    const sx = (x: number) => c.camera.worldToScreenX(x);
    const sy = (y: number) => c.camera.worldToScreenY(y);
    input.down(0, sx(1300), sy(2000), false);
    input.move(sx(1720), sy(2360));
    const before = boxes.at(-1)!.count;
    expect(before).toBe(384);

    // The pointer stays still for 60 ticks while the race runs.
    for (let k = 0; k < 60; k++) {
      step(w, c.commandsForStep());
      input.refresh(w.tick, c.alpha);
    }
    const shown = boxes.at(-1)!.count;
    expect(input.up(0, sx(1720), sy(2360))).toBe(true);
    expect(c.selection.count).not.toBe(before); // the swimmers really moved
    expect(shown).toBe(c.selection.count);
  });

  it('refresh recounts only when the displayed state changed, and not without a box', () => {
    const w = createMatch(config, 20261221);
    const c = new MatchController(w, referenceCamera());
    let calls = 0;
    const input = new BattlefieldInput(
      c,
      { setBox: () => calls++, ping: () => {}, clearPing: () => {} },
      INPUT.dragThresholdPx,
    );
    input.refresh(0, 1); // no gesture
    expect(calls).toBe(0);
    const sx = (x: number) => c.camera.worldToScreenX(x);
    const sy = (y: number) => c.camera.worldToScreenY(y);
    input.down(0, sx(1300), sy(2000), false);
    input.refresh(0, 1); // pressed, but below the drag threshold: no box yet
    expect(calls).toBe(0);
    input.move(sx(1720), sy(2360));
    const afterMove = calls;
    input.refresh(w.tick, 1);
    input.refresh(w.tick, 1); // same tick and alpha (paused): no recount
    expect(calls).toBe(afterMove + 1);
    input.refresh(w.tick, 0.5); // interpolation moved the picture
    expect(calls).toBe(afterMove + 2);
    input.cancel();
    const afterCancel = calls;
    input.refresh(w.tick + 1, 1);
    expect(calls).toBe(afterCancel);
  });
});

describe('battlefield input: live count after a camera transform change', () => {
  /** Paused G2 drag (seed 20261221) held still; the camera changes under it. */
  function pausedDrag() {
    const w = createMatch(config, 20261221);
    const cam = referenceCamera();
    const c = new MatchController(w, cam);
    const counts: number[] = [];
    const input = new BattlefieldInput(
      c,
      { setBox: (b) => b && counts.push(b.count), ping: () => {}, clearPing: () => {} },
      INPUT.dragThresholdPx,
    );
    // Screen corners fixed at the 1600x900 reference transform.
    const x0 = cam.worldToScreenX(1300);
    const y0 = cam.worldToScreenY(2000);
    const x1 = cam.worldToScreenX(1720);
    const y1 = cam.worldToScreenY(2360);
    input.down(0, x0, y0, false);
    input.move(x1, y1);
    input.refresh(w.tick, c.alpha);
    expect(counts.at(-1)).toBe(384);
    return { w, cam, c, input, counts, release: () => input.up(0, x1, y1) };
  }

  it('regression: a Guide inset change while paused updates the preview (456 = release)', () => {
    const { w, cam, c, input, counts, release } = pausedDrag();
    cam.setLeftInset(324); // the guide opens: the arena shifts right under the still box
    input.refresh(w.tick, c.alpha); // same tick and alpha: only the transform changed
    expect(counts.at(-1)).toBe(456);
    expect(release()).toBe(true);
    expect(c.selection.count).toBe(456);
  });

  it('regression: a viewport resize while paused updates the preview (191 = release)', () => {
    const { w, cam, c, input, counts, release } = pausedDrag();
    cam.setViewport(1500, 900);
    input.refresh(w.tick, c.alpha);
    expect(counts.at(-1)).toBe(191);
    expect(release()).toBe(true);
    expect(c.selection.count).toBe(191);
  });

  it('an unchanged paused transform causes no redundant preview recalculation', () => {
    const { w, cam, c, input, counts } = pausedDrag();
    const n = counts.length;
    for (let k = 0; k < 10; k++) input.refresh(w.tick, c.alpha);
    cam.setLeftInset(cam.insetLeft); // re-applying the same inset is not a change
    cam.setViewport(cam.width, cam.height);
    input.refresh(w.tick, c.alpha);
    expect(counts.length).toBe(n);
  });
});

describe('battlefield input: "T selected (+A)" badge (Phase 1C.1A.2)', () => {
  type Box = { count: number; added: number | null };
  function harness(seed = 20261221, preset: Parameters<typeof buildMatchConfig>[0] = 'reference') {
    const w = createMatch(buildMatchConfig(preset, 'scaled', { rules: MATCH_RULES }), seed);
    const cam = referenceCamera();
    const c = new MatchController(w, cam);
    const boxes: (Box | null)[] = [];
    const input = new BattlefieldInput(
      c,
      { setBox: (b) => boxes.push(b), ping: () => {}, clearPing: () => {} },
      INPUT.dragThresholdPx,
    );
    const sx = (x: number) => cam.worldToScreenX(x);
    const sy = (y: number) => cam.worldToScreenY(y);
    const last = () => boxes.at(-1)!;
    /** Drags a world box; returns the last preview and the selection after release. */
    const drag = (x0: number, y0: number, x1: number, y1: number, shift: boolean) => {
      const prior = c.selection.count;
      input.down(0, sx(x0), sy(y0), shift);
      input.move(sx(x1), sy(y1));
      input.refresh(w.tick, c.alpha);
      const shown = last();
      input.up(0, sx(x1), sy(y1));
      return { shown, prior, after: c.selection.count };
    };
    return { w, cam, c, input, boxes, sx, sy, last, drag };
  }
  const expectExact = (
    r: { shown: Box | null; prior: number; after: number },
    additive: boolean,
  ) => {
    expect(r.shown!.count).toBe(r.after);
    expect(r.shown!.added).toBe(additive ? r.after - r.prior : null);
  };

  it('a plain drag reports the total only (added = null)', () => {
    const { drag } = harness();
    const r = drag(1300, 2000, 1720, 2360, false);
    expectExact(r, false);
    expect(r.after).toBe(384);
  });

  it('overlapping additive boxes: T is the union, A the newly added unique swimmers', () => {
    const B = [600, 1950, 1300, 2380] as const;
    const alone = harness().drag(...B, false).after; // box B on its own
    const { drag } = harness();
    drag(300, 1950, 900, 2380, false);
    const r = drag(...B, true);
    expectExact(r, true);
    expect(r.prior).toBeGreaterThan(0);
    expect(r.shown!.added).toBeGreaterThan(0);
    // The overlap is counted once: fewer added than box B selects alone.
    expect(r.shown!.added).toBeLessThan(alone);
    expect(r.after).toBe(r.prior + r.shown!.added!);
  });

  it('an additive box entirely over already-selected swimmers shows (+0)', () => {
    const { drag } = harness();
    drag(1300, 2000, 1720, 2360, false);
    const r = drag(1400, 2100, 1600, 2300, true);
    expectExact(r, true);
    expect(r.shown!.added).toBe(0);
    expect(r.after).toBe(r.prior);
  });

  it('additive from an empty selection: A = T', () => {
    const { drag } = harness();
    const r = drag(1300, 2000, 1720, 2360, true);
    expectExact(r, true);
    expect(r.shown!.added).toBe(r.after);
  });

  it('a stationary additive drag while swimmers move for 60 ticks still equals release', () => {
    const { w, c, input, sx, sy, last, drag } = harness();
    drag(300, 1950, 900, 2380, false);
    const prior = c.selection.count;
    input.down(0, sx(1300), sy(2000), true);
    input.move(sx(1720), sy(2360));
    for (let k = 0; k < 60; k++) {
      step(w, c.commandsForStep());
      input.refresh(w.tick, c.alpha);
    }
    const shown = last()!;
    input.up(0, sx(1720), sy(2360));
    expect(shown.count).toBe(c.selection.count);
    expect(shown.added).toBe(c.selection.count - prior);
  });

  it('additive preview after a Guide inset change and a resize while paused equals release', () => {
    for (const change of ['inset', 'resize'] as const) {
      const { w, cam, c, input, sx, sy, last, drag } = harness();
      drag(300, 1950, 900, 2380, false);
      const prior = c.selection.count;
      const x0 = sx(1300);
      const y0 = sy(2000);
      const x1 = sx(1720);
      const y1 = sy(2360);
      input.down(0, x0, y0, true);
      input.move(x1, y1);
      input.refresh(w.tick, c.alpha);
      if (change === 'inset') cam.setLeftInset(324);
      else cam.setViewport(1500, 900);
      input.refresh(w.tick, c.alpha);
      const shown = last()!;
      input.up(0, x1, y1);
      expect(shown.count).toBe(c.selection.count);
      expect(shown.added).toBe(c.selection.count - prior);
    }
  });

  it.each(['squad', 'tactical', 'skirmish', 'battle'] as const)(
    '%s: preview equals release in all four drag directions, plain and additive',
    (preset) => {
      const corners: [number, number, number, number][] = [
        [1100, 1950, 1800, 2400],
        [1800, 2400, 1100, 1950],
        [1800, 1950, 1100, 2400],
        [1100, 2400, 1800, 1950],
      ];
      for (const [x0, y0, x1, y1] of corners) {
        const h = harness(20261221, preset);
        const plain = h.drag(x0, y0, x1, y1, false);
        expectExact(plain, false);
        expect(plain.after).toBeGreaterThan(0);
        const add = h.drag(300, 1950, 1300, 2400, true);
        expectExact(add, true);
      }
    },
  );
});
