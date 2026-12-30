/**
 * Phase 1C.1A.3 Corrective Checkpoint A.1.1 (Codex-A1-followup.md, U3):
 * the production-controller enclosure experiment. Cyan box-selects a block of
 * traffic at tick 190 and presses Morph then Hold; every match runs to its end
 * through the real MatchController, command queue and step() (no world
 * writes). Geometry is audited on the stored final positions after every step
 * (auditContacts, step-exact pass eligibility).
 *
 * U3 (unchanged, human-approved): obstructed overlap <= contactSlack (1 wu)
 * unless the Racer is counted unresolved; unresolved overlap <= the Racer
 * radius; every unresolved run ends within 10 ticks.
 *
 * STATUS (A.1.2, stop condition reported for a human decision): rollback
 * ordering (R1) removes every unflagged violation; five-tick emergency passage
 * (R2) meets the 10-tick run in Squad/Tactical/Skirmish but not Battle; the
 * provisional physical-run ceiling, inherited non-growth and body-body
 * persistence are not met in packed crowds. Unmet invariants follow the A12-06
 * pattern below; nothing was relaxed.
 */
import { describe, expect, it } from 'vitest';
import { ROLES } from '../../src/config';
import {
  ENCLOSURE_PRESETS,
  ENCLOSURE_SEEDS,
  runEnclosureTrial,
  type EnclosureTrial,
} from '../../bench/enclosure';
import { RACER } from '../../src/config/racer';
import { obstructsAt } from '../../src/sim';
import type { PresetName } from '../../src/config/presets';

const U3_RUN = 10;
const cache = new Map<PresetName, EnclosureTrial[]>();
function trials(preset: PresetName): EnclosureTrial[] {
  let t = cache.get(preset);
  if (!t) {
    t = ENCLOSURE_SEEDS.map((seed) => runEnclosureTrial(preset, seed));
    cache.set(preset, t);
  }
  return t;
}
const tag = (t: EnclosureTrial) => `${t.preset} seed ${t.seed}`;

/**
 * A.1.2 measured state (R1 rollback order + R2 five-tick emergency passage,
 * 16 trials, seeds 20261221/1/2/3). An invariant that is met is an ordinary
 * test. An invariant that is NOT met is reported (A12-06) as:
 *  1. a narrow it.fails with one assertion; it returns normally (so it.fails
 *     turns red) if the measurement is invalid, so a setup error never
 *     satisfies it;
 *  2. an ordinary worsening guard: measured <= the documented A.1.2 baseline
 *     (+ 2e-4 storage tolerance for geometry; counts exact).
 * Baselines are the per-preset maximum over the four seeds.
 */
interface OpenBaseline {
  readonly preset: PresetName;
  readonly baseline: number;
}
const GEOM_TOL = 2e-4;
const X2_RUN = 70;
const BB_NEW_PEN = 5;
const BB_RUN = 10;
const N5_MAX = 5;

/**
 * U3 run <= 10: met in every preset since A.1.3 Stage 5 (F1 failed-Morph
 * release + tie2). Was NOT MET in A.1.2 Battle (31 seed 2, 42 seed 3: Racers
 * anchored by the Hold of a failed Morph); Stage 5 measured 5.
 */
const RUN_OPEN: readonly OpenBaseline[] = [];
/**
 * X2 physical-overlap run <= 70 (provisional ceiling): met since A.1.3 Stage 5.
 * Was NOT MET in A.1.2 (Skirmish 74, Battle 112); Stage 5 measured 50 / 55.
 */
const X2_OPEN: readonly OpenBaseline[] = [];
/** I2 inherited Racer-body non-growth: NOT MET in Battle (max increase 1.4727 wu). */
const I2_OPEN: readonly OpenBaseline[] = [{ preset: 'battle', baseline: 1.4727 }];
/** I1 inherited Racer-body acceptance-step violations: NOT MET in Battle (max 6 per trial). */
const I1_OPEN: readonly OpenBaseline[] = [{ preset: 'battle', baseline: 6 }];
/** BB-N duration / BB-P persistence (new body-body pairs, <= 10 ticks): NOT MET. */
const BB_RUN_OPEN: readonly OpenBaseline[] = [
  { preset: 'tactical', baseline: 82 },
  { preset: 'skirmish', baseline: 75 },
  { preset: 'battle', baseline: 69 },
];
/** BB-W inherited body-body non-worsening: NOT MET in Skirmish and Battle. */
const BB_W_OPEN: readonly OpenBaseline[] = [
  { preset: 'skirmish', baseline: 0.1977 },
  { preset: 'battle', baseline: 2.2502 },
];
const baselineOf = (open: readonly OpenBaseline[], preset: PresetName) =>
  open.find((o) => o.preset === preset)?.baseline;

/** A.1.1 conversion totals per preset (completed, accepted), for the R6 guards. */
const A11_CONVERSION: Readonly<Record<PresetName, readonly [number, number]>> = {
  squad: [10, 10],
  tactical: [103, 106],
  skirmish: [129, 201],
  battle: [158, 519],
};

/** Max over the preset's trials of a finite measurement; undefined if any trial is invalid. */
function maxOf(preset: PresetName, f: (t: EnclosureTrial) => number): number | undefined {
  let m = -Infinity;
  for (const t of trials(preset)) {
    const v = f(t);
    if (!t.ended || !Number.isFinite(v)) return undefined;
    m = Math.max(m, v);
  }
  return m;
}

/**
 * Registers an invariant: ordinary if met (no baseline), otherwise the
 * A12-06 pair (narrow it.fails + worsening guard against the baseline).
 */
function invariant(
  preset: PresetName,
  name: string,
  limit: number,
  open: readonly OpenBaseline[],
  f: (t: EnclosureTrial) => number,
  tol = 0,
): void {
  const base = baselineOf(open, preset);
  const opts = { timeout: 120_000 };
  if (base === undefined) {
    it(`${preset}: ${name} <= ${limit}`, opts, () => {
      for (const t of trials(preset)) {
        expect(t.ended, `${tag(t)}: ended`).toBe(true);
        expect(f(t), `${tag(t)}: ${name}`).toBeLessThanOrEqual(limit + tol);
      }
    });
    return;
  }
  it.fails(`${preset}: ${name} <= ${limit} (OPEN: A.1.2 measured ${base})`, opts, () => {
    const v = maxOf(preset, f);
    if (v === undefined) return; // invalid setup must not satisfy it.fails
    expect(v).toBeLessThanOrEqual(limit + tol);
  });
  it(`${preset}: ${name} does not worsen past the A.1.2 baseline ${base}`, opts, () => {
    const v = maxOf(preset, f);
    expect(v, 'valid measurement').toBeDefined();
    expect(v as number).toBeLessThanOrEqual(base + tol);
  });
}

describe('U3 in production play: Morph + Hold inside traffic at tick 190', () => {
  for (const preset of ENCLOSURE_PRESETS) {
    it(
      `${preset}: ends; keep-out, fallbacks and unresolved overlap (<= Racer radius) hold`,
      {
        timeout: 120_000,
      },
      () => {
        for (const t of trials(preset)) {
          expect(t.ended, `${tag(t)}: ended`).toBe(true);
          expect(t.keepOutViolations, `${tag(t)}: keep-out`).toBe(0);
          expect(t.fallbacks, `${tag(t)}: integration fallbacks`).toBe(0);
          expect(t.auditUnresolved, `${tag(t)}: unresolved overlap`).toBeLessThanOrEqual(
            RACER.radius,
          );
        }
      },
    );

    // R1 (rollback resolved against final bodies): met everywhere.
    it(`${preset}: no unflagged Racer-body overlap > slack`, { timeout: 120_000 }, () => {
      for (const t of trials(preset)) {
        expect(t.violations, `${tag(t)}: Racer-body violations`).toBe(0);
      }
    });
    invariant(preset, 'unresolved run (U3)', U3_RUN, RUN_OPEN, (t) => t.maxUnresolvedTicks);

    // R2/R3: physical escape (X1, X3 met; X2 Open where measured above 70).
    it(
      `${preset}: every finished episode escaped or resolved (X1/X3)`,
      { timeout: 120_000 },
      () => {
        for (const t of trials(preset)) {
          for (const e of t.tracker.episodes) {
            expect(
              [
                'RESOLVED_NO_GRANT',
                'ESCAPED_1',
                'ESCAPED_2',
                'IN_PROGRESS_AT_END',
                'ENDED_NOT_SWIMMING',
              ],
              `${tag(t)}: unit ${e.unit} episode outcome`,
            ).toContain(e.outcome);
          }
        }
      },
    );
    invariant(preset, 'physical overlap run (X2)', X2_RUN, X2_OPEN, (t) => t.tracker.maxPhysRun);

    // R4 / A12-03: non-inherited overlap strict (N5, met); inherited (HD-R4 Open category).
    invariant(
      preset,
      'non-inherited unresolved overlap (N5)',
      N5_MAX,
      [],
      (t) => t.tracker.maxNonInheritedUnresolved,
      GEOM_TOL,
    );
    invariant(
      preset,
      'inherited acceptance-step violations (I1)',
      0,
      I1_OPEN,
      (t) => t.tracker.inheritedRB.i1Violations,
    );
    invariant(
      preset,
      'inherited Racer-body increase on hard steps (I2)',
      0,
      I2_OPEN,
      (t) => t.tracker.inheritedRB.maxIncrease,
      GEOM_TOL,
    );

    // R5 / A12-05: body-body categories.
    invariant(
      preset,
      'new body-body penetration (BB-N)',
      BB_NEW_PEN,
      [],
      (t) => t.tracker.bodyBody.newMaxPenetration,
      GEOM_TOL,
    );
    invariant(
      preset,
      'new body-body run (BB-N)',
      BB_RUN,
      BB_RUN_OPEN,
      (t) => t.tracker.bodyBody.newMaxRun,
    );
    invariant(
      preset,
      'body-body overlap persisting after completion (BB-P)',
      BB_RUN,
      BB_RUN_OPEN,
      (t) => t.tracker.bodyBody.persistentAfterCompletion,
    );
    invariant(
      preset,
      'inherited body-body increase (BB-W)',
      0,
      BB_W_OPEN,
      (t) => t.tracker.bodyBody.inherited.maxIncrease,
      GEOM_TOL,
    );
    invariant(
      preset,
      'growth-created body-body pair-steps',
      0,
      [],
      (t) => t.tracker.bodyBody.growthCreated,
    );

    // R6: conversion guards (approved: >= 90% of A.1.1 completed; ratio within 10 points).
    it(`${preset}: Morph conversion stays within the approved guards`, { timeout: 120_000 }, () => {
      let completed = 0;
      let accepted = 0;
      for (const t of trials(preset)) {
        expect(t.completed + t.rolledBack + t.morphingAtEnd, `${tag(t)}: accepted`).toBe(
          t.accepted,
        );
        completed += t.completed;
        accepted += t.accepted;
      }
      const [c11, a11] = A11_CONVERSION[preset];
      expect(completed).toBeGreaterThanOrEqual(Math.ceil(0.9 * c11));
      expect(completed / accepted).toBeGreaterThanOrEqual(c11 / a11 - 0.1);
    });

    // A.1.3 Stage 5 (F1): every Morph in this procedure is a same-tick Morph +
    // Hold, so every rollback must release its Hold automatically and every
    // completion must keep it; the read-only ReleaseObserver explains every
    // Hold end and checks paired => HOLD and morphing plus the counters.
    it(`${preset}: F1 releases explained, no observer violations`, { timeout: 120_000 }, () => {
      let released = 0;
      for (const t of trials(preset)) {
        const r = t.release;
        expect(r.violations, `${tag(t)}: ${r.firstViolation ?? ''}`).toBe(0);
        expect(r.autoReleases, `${tag(t)}: releases = rollbacks`).toBe(t.rolledBack);
        expect(r.stillHeldRollbacks, `${tag(t)}: no held rollback`).toBe(0);
        expect(r.heldCompletions, `${tag(t)}: completions keep their Hold`).toBe(t.completed);
        released += r.autoReleases;
      }
      if (preset === 'battle') expect(released).toBeGreaterThan(0);
    });
  }

  it('Battle seed 20261221: Racer 569 / body 69 when world.tick is 191 (after step 190; Codex: 1.142 wu)', () => {
    let o = Number.NaN;
    let flagged = false;
    runEnclosureTrial('battle', 20261221, (w) => {
      if (w.tick !== 191) return;
      const r = w.roles;
      o =
        r.radius[69] +
        r.radius[569] -
        Math.hypot(w.posX[69] - w.posX[569], w.posY[69] - w.posY[569]);
      flagged = r.unresolvedTicks[569] > 0 || !obstructsAt(w, 69, 569, 190);
    });
    expect(Number.isNaN(o)).toBe(false);
    if (!flagged) expect(o).toBeLessThanOrEqual(ROLES.blocker.contactSlack + 2e-4);
  });
});
