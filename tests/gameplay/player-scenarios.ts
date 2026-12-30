/**
 * Phase 1C.1A.3, A.1.4 Readiness Closure (HD-3, human-approved): regression
 * guards for the frozen player-reachable Morph scenarios S1 / S4 / S5
 * (bench/player-scenarios.ts), 4 presets x 4 seeds each, through the real
 * MatchController -> CommandQueue -> step pipeline (no world writes, never
 * stepping past a result).
 *
 * The verdict functions are pure: each returns the list of failure messages
 * (scenario, preset, seed, actual, required), so a test asserts an empty list
 * and its failure names the metric and the trial. Aggregate guards always check
 * the seed set first, so a missing, duplicated or unknown seed never passes.
 *
 * Guards (A.1.4 baselines at a31aa1f, four seeds aggregated, exact integers):
 *  - completed >= ceil(0.9 * baseline completed)            (HD-3.2)
 *  - completed / resolved >= baseline rate - 0.10           (HD-3.2)
 *  - selected and accepted >= ceil(0.9 * baseline)          (cohort guard, approved)
 *  - per trial: accounting identities, every Morph resolved by the result,
 *    command authority                                       (integrity)
 *  - per trial: existing safety limits (U3, X2, N5, unflagged, fallbacks,
 *    keep-out, emergency budget, episode outcomes, I1 / I2)  (HD-3.3)
 * Body-body (BB-N / BB-P / BB-W) values are observations only (HD-3.4): printed
 * by the bench, never asserted here. These guards protect against regression;
 * they do not declare the conversion rates balanced or desirable.
 */
import { describe, expect, it } from 'vitest';
import { ROLES } from '../../src/config';
import { RACER } from '../../src/config/racer';
import type { PresetName } from '../../src/config/presets';
import {
  PLAYER_BASELINES,
  PLAYER_PRESETS,
  PLAYER_SEEDS,
  runPlayerScenarioTrial,
  type PlayerScenarioTrial,
  type ScenarioBaseline,
  type ScenarioId,
} from '../../bench/player-scenarios';

/** Plain per-trial measurements (also built synthetically by the negative controls). */
export interface ScenarioMeasurement {
  readonly label: string;
  readonly seed: number;
  readonly ended: boolean;
  readonly morphIssued: boolean;
  readonly selected: number;
  readonly requested: number;
  readonly accepted: number;
  readonly rejectedCapacity: number;
  readonly rejectedAlready: number;
  readonly rejectedKeepOut: number;
  readonly completed: number;
  readonly rolledBack: number;
  readonly unresolvedAtResult: number;
  readonly cyanBlockers: number;
  readonly amberMorphAccepted: number;
  readonly safety: Readonly<Record<SafetyKey, number>>;
}

export type SafetyKey =
  | 'U3'
  | 'X2'
  | 'N5'
  | 'unresolvedOverlap'
  | 'unflagged'
  | 'fallbacks'
  | 'keepOut'
  | 'maxGrantsPerEpisode'
  | 'badEpisodes'
  | 'I1'
  | 'I2';

const GEOM_TOL = 2e-4;
/** Existing definitions and limits (tests/gameplay/enclosure.test.ts, ROLES). */
export const SAFETY_LIMITS: readonly { key: SafetyKey; name: string; limit: number }[] = [
  { key: 'U3', name: 'unresolved run (U3)', limit: 10 },
  { key: 'X2', name: 'physical overlap run (X2)', limit: 70 },
  { key: 'N5', name: 'non-inherited unresolved overlap (N5)', limit: 5 + GEOM_TOL },
  { key: 'unresolvedOverlap', name: 'unresolved overlap (<= Racer radius)', limit: RACER.radius },
  { key: 'unflagged', name: 'unflagged Racer-body overlap > slack', limit: 0 },
  { key: 'fallbacks', name: 'integration fallbacks', limit: 0 },
  { key: 'keepOut', name: 'egg keep-out violations', limit: 0 },
  {
    key: 'maxGrantsPerEpisode',
    name: 'emergency grants per episode',
    limit: ROLES.antiLockdown.emergencyMaxPerEpisode,
  },
  { key: 'badEpisodes', name: 'exhausted or mismatched episodes', limit: 0 },
  { key: 'I1', name: 'inherited acceptance-step violations (I1)', limit: 0 },
  { key: 'I2', name: 'inherited Racer-body increase (I2)', limit: GEOM_TOL },
];

/** Episode outcomes allowed by the enclosure test (X1 / X3). */
const OK_OUTCOMES: ReadonlySet<string> = new Set([
  'RESOLVED_NO_GRANT',
  'ESCAPED_1',
  'ESCAPED_2',
  'IN_PROGRESS_AT_END',
  'ENDED_NOT_SWIMMING',
]);

export function measure(p: PlayerScenarioTrial): ScenarioMeasurement {
  const t = p.trial;
  const k = t.tracker;
  let maxGrants = 0;
  let bad = 0;
  for (const e of k.episodes) {
    maxGrants = Math.max(maxGrants, e.grants.length);
    if (!OK_OUTCOMES.has(e.outcome)) bad++;
  }
  return {
    label: `${p.scenario} ${t.preset} seed ${t.seed}`,
    seed: t.seed,
    ended: t.ended,
    morphIssued: t.morphIssued,
    selected: t.selected,
    requested: t.requested,
    accepted: t.accepted,
    rejectedCapacity: t.rejectedCapacity,
    rejectedAlready: t.rejectedAlready,
    rejectedKeepOut: t.rejectedKeepOut,
    completed: t.completed,
    rolledBack: t.rolledBack,
    unresolvedAtResult: t.morphingAtEnd,
    cyanBlockers: p.cyanBlockers,
    amberMorphAccepted: p.amberMorphAccepted,
    safety: {
      U3: t.maxUnresolvedTicks,
      X2: k.maxPhysRun,
      N5: k.maxNonInheritedUnresolved,
      unresolvedOverlap: t.auditUnresolved,
      unflagged: t.violations,
      fallbacks: t.fallbacks,
      keepOut: t.keepOutViolations,
      maxGrantsPerEpisode: maxGrants,
      badEpisodes: bad,
      I1: k.inheritedRB.i1Violations,
      I2: k.inheritedRB.maxIncrease,
    },
  };
}

/** Exactly the four reference seeds, each once. */
export function seedFailures(ms: readonly ScenarioMeasurement[], what: string): string[] {
  const out: string[] = [];
  const seen = ms.map((m) => m.seed);
  for (const s of PLAYER_SEEDS) {
    const n = seen.filter((x) => x === s).length;
    if (n !== 1) out.push(`${what}: reference seed ${s} present ${n} times (required once)`);
  }
  for (const s of seen) if (!PLAYER_SEEDS.includes(s)) out.push(`${what}: unexpected seed ${s}`);
  return out;
}

/** Per-trial accounting, resolution and command-authority identities. */
export function integrityFailures(ms: readonly ScenarioMeasurement[], what: string): string[] {
  const out = seedFailures(ms, what);
  for (const m of ms) {
    const f = (cond: boolean, msg: string) => {
      if (!cond) out.push(`${m.label}: ${msg}`);
    };
    f(m.ended, 'match did not reach a result');
    f(m.morphIssued, 'Morph command not issued at the frozen tick');
    f(m.selected > 0, 'empty selection');
    f(m.requested === m.selected, `requested ${m.requested} != selected ${m.selected}`);
    const rej = m.rejectedCapacity + m.rejectedAlready + m.rejectedKeepOut;
    f(
      m.requested === m.accepted + rej,
      `requested ${m.requested} != accepted ${m.accepted} + rejected ${rej}`,
    );
    f(
      m.accepted === m.completed + m.rolledBack + m.unresolvedAtResult,
      `accepted ${m.accepted} != completed ${m.completed} + rolled back ${m.rolledBack} + unresolved ${m.unresolvedAtResult}`,
    );
    f(
      m.unresolvedAtResult === 0,
      `${m.unresolvedAtResult} Morph(s) unresolved at the result (requires review)`,
    );
    f(
      m.cyanBlockers === m.completed,
      `Cyan Blockers ${m.cyanBlockers} != completed ${m.completed}`,
    );
    f(
      m.amberMorphAccepted === 0,
      `Amber accepted ${m.amberMorphAccepted} Morphs (command authority)`,
    );
  }
  return out;
}

const sum = (ms: readonly ScenarioMeasurement[], f: (m: ScenarioMeasurement) => number) =>
  ms.reduce((a, m) => a + f(m), 0);

/** HD-3.2 count guard: 10 * completed >= 9 * baseline (= completed >= ceil(0.9 * baseline)). */
export function completedFailures(
  ms: readonly ScenarioMeasurement[],
  base: ScenarioBaseline,
  what: string,
): string[] {
  const out = seedFailures(ms, what);
  const c = sum(ms, (m) => m.completed);
  if (10 * c < 9 * base.completed)
    out.push(`${what}: completed ${c} < ${base.minCompleted} (ceil(0.9 * ${base.completed}))`);
  return out;
}

/**
 * HD-3.2 rate guard on resolved transformations, exact integers:
 * c / (c + rb) >= bc / B - 1/10  <=>  10 * c * B >= (10 * bc - B) * (c + rb), B = bc + brb.
 * Zero resolved transformations (current or baseline) fails: the rate is undefined.
 */
export function rateFailures(
  ms: readonly ScenarioMeasurement[],
  base: ScenarioBaseline,
  what: string,
): string[] {
  const out = seedFailures(ms, what);
  const c = sum(ms, (m) => m.completed);
  const n = c + sum(ms, (m) => m.rolledBack);
  const B = base.completed + base.rolledBack;
  if (B <= 0) out.push(`${what}: baseline has 0 resolved transformations (rate undefined)`);
  else if (n <= 0) out.push(`${what}: 0 resolved transformations (rate undefined)`);
  else if (10 * c * B < (10 * base.completed - B) * n)
    out.push(
      `${what}: resolved completion rate ${c}/${n} = ${(c / n).toFixed(4)} < ${(base.completed / B - 0.1).toFixed(4)} (baseline ${base.completed}/${B} - 0.10)`,
    );
  return out;
}

/** Approved cohort guard: selected and accepted >= ceil(0.9 * baseline). */
export function cohortFailures(
  ms: readonly ScenarioMeasurement[],
  base: ScenarioBaseline,
  what: string,
): string[] {
  const out = seedFailures(ms, what);
  const sel = sum(ms, (m) => m.selected);
  const acc = sum(ms, (m) => m.accepted);
  if (10 * sel < 9 * base.selected)
    out.push(`${what}: selected ${sel} < ceil(0.9 * ${base.selected})`);
  if (10 * acc < 9 * base.accepted)
    out.push(`${what}: accepted ${acc} < ceil(0.9 * ${base.accepted})`);
  return out;
}

/** One safety metric, checked on every trial (never on an aggregate). */
export function safetyFailures(
  ms: readonly ScenarioMeasurement[],
  key: SafetyKey,
  what: string,
): string[] {
  const out = seedFailures(ms, what);
  const s = SAFETY_LIMITS.find((x) => x.key === key);
  if (!s) return [...out, `${what}: unknown safety key ${key}`];
  for (const m of ms) {
    const v = m.safety[key];
    if (!Number.isFinite(v)) out.push(`${m.label}: ${s.name} = ${v} (invalid measurement)`);
    else if (v > s.limit) out.push(`${m.label}: ${s.name} = ${v} > ${s.limit}`);
  }
  return out;
}

const cache = new Map<string, PlayerScenarioTrial[]>();
function trials(id: ScenarioId, preset: PresetName): PlayerScenarioTrial[] {
  const key = `${id}/${preset}`;
  let t = cache.get(key);
  if (!t) {
    t = PLAYER_SEEDS.map((seed) => runPlayerScenarioTrial(id, preset, seed));
    cache.set(key, t);
  }
  return t;
}
const measurements = (id: ScenarioId, preset: PresetName) => trials(id, preset).map(measure);

/** Registers the guards of one scenario (one test file per scenario, for parallel workers). */
/**
 * Per-test limit, the established enclosure-test pattern (enclosure.test.ts).
 * The first test of each preset fills the cache with its four full matches:
 * measured at A.1.4 closure in the full local suite, slowest 11.9 s (S1
 * Battle), only 1.7x under the 20 s default, which CI runners can exceed. The
 * global and CI defaults are unchanged; every other test here takes < 1 ms.
 */
const SCENARIO_TIMEOUT = { timeout: 120_000 };

export function registerScenarioGuards(
  id: ScenarioId,
  opts: { timeout?: number } = SCENARIO_TIMEOUT,
): void {
  describe(`${id} player-reachable Morph regression (A.1.4 closure, HD-3)`, () => {
    for (const preset of PLAYER_PRESETS) {
      const base = PLAYER_BASELINES[id][preset];
      const what = `${id} ${preset}`;
      it(`${preset}: baseline floor arithmetic`, () => {
        expect(base.minCompleted).toBe(Math.ceil((9 * base.completed) / 10));
      });
      it(`${preset}: accounting, resolution and command authority`, opts, () => {
        expect(integrityFailures(measurements(id, preset), what)).toEqual([]);
      });
      it(`${preset}: completed >= ${base.minCompleted} (90% of ${base.completed})`, opts, () => {
        expect(completedFailures(measurements(id, preset), base, what)).toEqual([]);
      });
      it(`${preset}: resolved completion rate >= baseline - 0.10`, opts, () => {
        expect(rateFailures(measurements(id, preset), base, what)).toEqual([]);
      });
      it(`${preset}: selected and accepted cohorts >= 90% of baseline`, opts, () => {
        expect(cohortFailures(measurements(id, preset), base, what)).toEqual([]);
      });
      for (const s of SAFETY_LIMITS) {
        it(`${preset}: ${s.name} <= ${s.limit} in every trial`, opts, () => {
          expect(safetyFailures(measurements(id, preset), s.key, what)).toEqual([]);
        });
      }
    }
    it('determinism: tactical seed 20261221 replays to the same hashes', opts, () => {
      const first = trials(id, 'tactical')[0];
      expect(first.trial.seed).toBe(20261221);
      const again = runPlayerScenarioTrial(id, 'tactical', 20261221);
      expect(again.hashes).toEqual(first.hashes);
      expect(again.trial.completed).toBe(first.trial.completed);
    });
  });
}
