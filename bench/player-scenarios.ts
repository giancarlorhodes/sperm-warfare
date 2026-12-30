/**
 * Phase 1C.1A.3, A.1.4 Readiness Closure (HD-3): the frozen player-reachable
 * Morph scenarios S1 / S4 / S5, shared by tests/gameplay/player-s*.test.ts and
 * this report (run directly: `npx --no-install tsx bench/player-scenarios.ts`).
 *
 * Each trial is the enclosure pipeline (bench/enclosure.ts runEnclosureTrial:
 * real MatchController box-select -> Morph -> CommandQueue -> step, read-only
 * audits, never stepping past a result) with a different FROZEN script. The
 * geometry and ticks were frozen in A.1.4 before evaluation and are never
 * recalibrated: a future production change must be measured against them.
 * Morph only (no Hold). S6 (group Move, then Morph) is excluded: inconclusive.
 *
 * The baselines are the A.1.4 measurements at commit a31aa1f (four seeds
 * aggregated). They are regression references, not balance targets.
 */
import type { PresetName } from '../src/config/presets';
import { hashOrders, hashRoles, hashWorld, TEAM_BLUE, TEAM_RED, type World } from '../src/sim';
import {
  ENCLOSURE_PRESETS,
  ENCLOSURE_SEEDS,
  runEnclosureTrial,
  type EnclosureTrial,
  type MorphScript,
} from './enclosure';

export type ScenarioId = 'S1' | 'S4' | 'S5';
export const PLAYER_SCENARIO_IDS: readonly ScenarioId[] = ['S1', 'S4', 'S5'];
export const PLAYER_PRESETS = ENCLOSURE_PRESETS;
export const PLAYER_SEEDS = ENCLOSURE_SEEDS;

/** S4 tick per preset: Morph-free calibration peak on seed 20261221, frozen in A.1.4. */
const S4_TICK: Readonly<Record<PresetName, number>> = {
  squad: 160,
  tactical: 165,
  skirmish: 160,
  battle: 135,
} as Readonly<Record<PresetName, number>>;

/** Frozen A.1.4 scripts (world units; box (x0, y0)-(x1, y1)). */
export function scenarioScript(id: ScenarioId, preset: PresetName): MorphScript {
  switch (id) {
    // Starting formation: the channel-side quarter of the Cyan spawn block.
    case 'S1':
      return { tick: 30, box: [1455, 1950, 1850, 2400], hold: false };
    // Congested central entrance: the channel mouth at its calibrated peak.
    case 'S4': {
      const tick = S4_TICK[preset];
      if (tick === undefined) throw new Error(`S4: no frozen tick for ${preset}`);
      return { tick, box: [1880, 1960, 2120, 2160], hold: false };
    }
    // Outer flank lane.
    case 'S5':
      return { tick: 190, box: [200, 1500, 650, 2100], hold: false };
  }
}

/** Aggregated A.1.4 reference (four seeds), exact integers. */
export interface ScenarioBaseline {
  readonly selected: number;
  readonly accepted: number;
  readonly completed: number;
  readonly rolledBack: number;
  /** ceil(0.9 * completed), stored so the arithmetic is reviewable. */
  readonly minCompleted: number;
}
const b = (
  selected: number,
  accepted: number,
  completed: number,
  rolledBack: number,
  minCompleted: number,
): ScenarioBaseline => ({ selected, accepted, completed, rolledBack, minCompleted });

export const PLAYER_BASELINES: Readonly<
  Record<ScenarioId, Readonly<Record<PresetName, ScenarioBaseline>>>
> = {
  S1: {
    squad: b(10, 9, 9, 0, 9),
    tactical: b(107, 107, 107, 0, 97),
    skirmish: b(201, 201, 199, 2, 180),
    battle: b(531, 531, 439, 92, 396),
  } as Readonly<Record<PresetName, ScenarioBaseline>>,
  S4: {
    squad: b(8, 8, 8, 0, 8),
    tactical: b(60, 60, 60, 0, 54),
    skirmish: b(119, 119, 98, 21, 89),
    battle: b(280, 280, 119, 161, 108),
  } as Readonly<Record<PresetName, ScenarioBaseline>>,
  S5: {
    squad: b(18, 12, 12, 0, 11),
    tactical: b(179, 120, 120, 0, 108),
    skirmish: b(353, 240, 231, 9, 208),
    battle: b(903, 600, 438, 162, 395),
  } as Readonly<Record<PresetName, ScenarioBaseline>>,
};

export interface PlayerScenarioTrial {
  readonly scenario: ScenarioId;
  readonly trial: EnclosureTrial;
  readonly script: MorphScript;
  /** Final-state counters read after the last step (read-only). */
  readonly cyanBlockers: number;
  readonly amberMorphAccepted: number;
  readonly hashes: { readonly world: number; readonly roles: number; readonly orders: number };
}

export function runPlayerScenarioTrial(
  scenario: ScenarioId,
  preset: PresetName,
  seed: number,
): PlayerScenarioTrial {
  const script = scenarioScript(scenario, preset);
  let last: World | null = null;
  const trial = runEnclosureTrial(
    preset,
    seed,
    (w) => {
      last = w;
    },
    script,
  );
  const w = last as World | null;
  if (w === null) throw new Error(`${scenario} ${preset} seed ${seed}: no step ran`);
  return {
    scenario,
    trial,
    script,
    cyanBlockers: w.roles.blockers[TEAM_BLUE],
    amberMorphAccepted: w.roles.morphAccepted[TEAM_RED],
    hashes: { world: hashWorld(w) >>> 0, roles: hashRoles(w) >>> 0, orders: hashOrders(w) >>> 0 },
  };
}

export function fmtPlayerTrial(p: PlayerScenarioTrial): string {
  const t = p.trial;
  const k = t.tracker;
  const bb = k.bodyBody;
  let maxGrants = 0;
  for (const e of k.episodes) maxGrants = Math.max(maxGrants, e.grants.length);
  return [
    `${p.scenario} ${t.preset.padEnd(8)} ${String(t.seed).padStart(8)}`,
    `end ${t.ended ? t.endTick : 'NO'} r${t.result} mT ${p.script.tick}`,
    `sel ${t.selected} req ${t.requested} elig ${t.eligible} acc ${t.accepted}`,
    `rej cap ${t.rejectedCapacity} alr ${t.rejectedAlready} ko ${t.rejectedKeepOut}`,
    `done ${t.completed} rb ${t.rolledBack} open ${t.morphingAtEnd} blk ${p.cyanBlockers} amberAcc ${p.amberMorphAccepted}`,
    `U3 ${t.maxUnresolvedTicks} X2 ${k.maxPhysRun} N5 ${k.maxNonInheritedUnresolved.toFixed(3)} unres ${t.auditUnresolved.toFixed(3)}`,
    `I1 ${k.inheritedRB.i1Violations} I2 ${k.inheritedRB.maxIncrease.toFixed(4)}`,
    `unfl ${t.violations} ko ${t.keepOutViolations} fb ${t.fallbacks} grantsMax ${maxGrants} denied ${t.emergencyDenied}`,
    `BB(observed) N ${bb.newMaxRun} P ${bb.persistentAfterCompletion} pen ${bb.newMaxPenetration.toFixed(2)} W ${bb.inherited.maxIncrease.toFixed(4)} grow ${bb.growthCreated}`,
    `hash ${p.hashes.world}/${p.hashes.roles}/${p.hashes.orders}`,
  ].join('  ');
}

const isMain = process.argv[1] !== undefined && /player-scenarios\.ts$/.test(process.argv[1]);
if (isMain) {
  console.log(
    'A.1.4 frozen player scenarios S1 / S4 / S5 (Morph only), seeds',
    PLAYER_SEEDS.join(' '),
  );
  for (const id of PLAYER_SCENARIO_IDS)
    for (const preset of PLAYER_PRESETS) {
      let c = 0;
      let rb = 0;
      let sel = 0;
      let acc = 0;
      for (const seed of PLAYER_SEEDS) {
        const p = runPlayerScenarioTrial(id, preset, seed);
        console.log(fmtPlayerTrial(p));
        c += p.trial.completed;
        rb += p.trial.rolledBack;
        sel += p.trial.selected;
        acc += p.trial.accepted;
      }
      const base = PLAYER_BASELINES[id][preset];
      console.log(
        `  TOTAL ${id} ${preset}: sel ${sel}/${base.selected} acc ${acc}/${base.accepted} done ${c}/${base.completed} rb ${rb}/${base.rolledBack} (min completed ${base.minCompleted})`,
      );
    }
}
