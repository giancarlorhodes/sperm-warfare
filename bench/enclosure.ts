/**
 * Phase 1C.1A.3 Corrective Checkpoints A.1.1 / A.1.2: the Codex production-controller
 * enclosure experiment (Codex-A1-followup.md), shared by
 * tests/gameplay/enclosure.test.ts and this bench (run directly:
 * `npx --no-install tsx bench/enclosure.ts`).
 *
 * Real MatchController, 4000x2400 camera with RENDER.arenaFitMargin, viewport
 * 1600x900, insets 70/70, scaled MATCH_RULES, untouched start. At
 * world.tick === 190 Cyan box-selects world (1920,1670)-(2070,1960) (no
 * shift), presses Morph then Hold, and the match runs to its end. No world
 * writes. Every step is audited on the STORED final positions: the hard
 * contact audit (auditContacts) and the A.1.2 trackers (bench/trackers.ts:
 * physical escape, inherited overlap, body-body categories, re-anchor drift).
 */
import { buildMatchConfig, MATCH_RULES } from '../src/config';
import type { PresetName } from '../src/config/presets';
import { RENDER } from '../src/config/render';
import { MatchController } from '../src/app/match-controller';
import { Camera } from '../src/render/camera';
import {
  escapeTimes,
  GeometryTracker,
  outcomeCounts,
  ReleaseObserver,
  type ReleaseReport,
  type TrackerReport,
} from './trackers';
import {
  AUDIT_BB_VIOLATIONS,
  AUDIT_BODY_BODY,
  AUDIT_SETTLED,
  AUDIT_SIZE,
  AUDIT_UNRESOLVED,
  AUDIT_VIOLATIONS,
  auditContacts,
  createMatch,
  keepOutRadius,
  REJECT_ALREADY,
  REJECT_CAPACITY,
  REJECT_COUNT,
  REJECT_KEEPOUT,
  RESULT_NONE,
  TEAM_BLUE,
  type World,
} from '../src/sim';

export const ENCLOSURE_PRESETS: readonly PresetName[] = ['squad', 'tactical', 'skirmish', 'battle'];
export const ENCLOSURE_SEEDS: readonly number[] = [20261221, 1, 2, 3];
export const ENCLOSURE_TICK = 190;
const MAX_TICKS = 20000;

/**
 * A scripted player action: at world.tick === tick, box-select the world
 * rectangle (x0, y0)-(x1, y1) (no shift), press Morph, and press Hold too if
 * `hold`. The default is the enclosure procedure; A.1.4 closure reuses the
 * same measured run for the frozen player scenarios (bench/player-scenarios.ts).
 */
export interface MorphScript {
  readonly tick: number;
  readonly box: readonly [number, number, number, number];
  readonly hold: boolean;
}
export const ENCLOSURE_SCRIPT: MorphScript = {
  tick: ENCLOSURE_TICK,
  box: [1920, 1670, 2070, 1960],
  hold: true,
};

export interface EnclosureTrial {
  readonly preset: PresetName;
  readonly seed: number;
  readonly ended: boolean;
  readonly result: number;
  readonly endTick: number;
  readonly selected: number;
  /** The script's Morph produced a command (A.1.4 closure integrity guard). */
  readonly morphIssued: boolean;
  readonly requested: number;
  readonly accepted: number;
  readonly rejectedCapacity: number;
  readonly rejectedAlready: number;
  readonly rejectedKeepOut: number;
  readonly completed: number;
  readonly rolledBack: number;
  readonly stallTicks: number;
  readonly holds: number;
  readonly maxUnresolvedTicks: number;
  readonly maxResidual: number;
  readonly auditSettled: number;
  readonly auditUnresolved: number;
  readonly auditBodyBody: number;
  readonly violations: number;
  readonly bodyBodyViolations: number;
  readonly keepOutViolations: number;
  readonly fallbacks: number;
  readonly maxBlockedTicks: number;
  readonly passGrants: number;
  readonly bodyTicks: number;
  readonly unresolvedEvents: number;
  /** A.1.2 conversion terminal states and emergency counters. */
  readonly eligible: number;
  readonly morphingAtEnd: number;
  readonly emergencyGrants: number;
  readonly emergencyDenied: number;
  readonly emergencyReanchors: number;
  readonly normalSuperseded: number;
  readonly tracker: TrackerReport;
  /** A.1.3 Stage 5: F1 automatic releases and Hold outcomes (read-only observer). */
  readonly release: ReleaseReport;
}

function camera(): Camera {
  const cam = new Camera(4000, 2400, RENDER.arenaFitMargin);
  cam.setViewport(1600, 900);
  cam.setInsets(70, 70);
  return cam;
}

export function runEnclosureTrial(
  preset: PresetName,
  seed: number,
  onStep?: (w: World, audit: Float64Array) => void,
  script: MorphScript = ENCLOSURE_SCRIPT,
): EnclosureTrial {
  const w = createMatch(buildMatchConfig(preset, 'scaled', { rules: MATCH_RULES }), seed);
  const cam = camera();
  const c = new MatchController(w, cam);
  const audit = new Float64Array(AUDIT_SIZE);
  const K = keepOutRadius(w);
  let selected = 0;
  let morphCmd = null as ReturnType<MatchController['morph']>['command'];
  let confirmed: ReturnType<MatchController['confirmed']> = null;
  let settled = 0;
  let unresolved = 0;
  let bodyBody = 0;
  let violations = 0;
  let bbViolations = 0;
  let keepOut = 0;
  let stallTicks = 0;
  let bodyTicks = 0;
  let unresolvedEvents = 0;
  const tracker = new GeometryTracker(w.capacity);
  tracker.begin(w);
  // Same simulation as step(w, commands); also classifies every Hold outcome.
  const release = new ReleaseObserver(w.capacity);
  while (w.match.result === RESULT_NONE && w.tick < MAX_TICKS) {
    if (w.tick === script.tick) {
      const [x0, y0, x1, y1] = script.box;
      c.box(
        cam.worldToScreenX(x0),
        cam.worldToScreenY(y0),
        cam.worldToScreenX(x1),
        cam.worldToScreenY(y1),
        false,
      );
      selected = c.selection.count;
      morphCmd = c.morph().command;
      if (script.hold) c.hold();
    }
    const before = w.roles.contactUnresolved;
    release.step(w, c.commandsForStep());
    unresolvedEvents += w.roles.contactUnresolved - before;
    if (confirmed === null && morphCmd !== null) confirmed = c.confirmed(morphCmd);
    auditContacts(w, w.tick - 1, audit);
    tracker.observe(w);
    settled = Math.max(settled, audit[AUDIT_SETTLED]);
    unresolved = Math.max(unresolved, audit[AUDIT_UNRESOLVED]);
    bodyBody = Math.max(bodyBody, audit[AUDIT_BODY_BODY]);
    violations += audit[AUDIT_VIOLATIONS];
    bbViolations += audit[AUDIT_BB_VIOLATIONS];
    const r = w.roles;
    if (r.bodies > 0) {
      for (let i = 0; i < w.capacity; i++) {
        if (r.body[i] === 0 || w.alive[i] === 0 || w.state[i] !== 0) continue;
        bodyTicks++;
        if (r.morphing[i] === 1 && r.morphStall[i] > 0) stallTicks++;
        if (Math.hypot(w.posX[i] - w.arena.eggX, w.posY[i] - w.arena.eggY) < K + r.radius[i]) {
          keepOut++;
        }
      }
    }
    onStep?.(w, audit);
  }
  const r = w.roles;
  const rej = TEAM_BLUE * REJECT_COUNT;
  const requested = confirmed?.requested ?? 0;
  return {
    preset,
    seed,
    ended: w.match.result !== RESULT_NONE,
    result: w.match.result,
    endTick: w.tick,
    selected,
    morphIssued: morphCmd !== null,
    requested,
    accepted: r.morphAccepted[TEAM_BLUE],
    rejectedCapacity: r.morphRejected[rej + REJECT_CAPACITY],
    rejectedAlready: r.morphRejected[rej + REJECT_ALREADY],
    rejectedKeepOut: r.morphRejected[rej + REJECT_KEEPOUT],
    completed: r.morphCompleted[TEAM_BLUE],
    rolledBack: r.morphFailed[TEAM_BLUE],
    stallTicks,
    holds: r.holdAccepted[TEAM_BLUE],
    maxUnresolvedTicks: r.maxUnresolvedTicks,
    maxResidual: r.maxResidual,
    auditSettled: settled,
    auditUnresolved: unresolved,
    auditBodyBody: bodyBody,
    violations,
    bodyBodyViolations: bbViolations,
    keepOutViolations: keepOut,
    fallbacks: w.stats.totalCollisionFallbacks,
    maxBlockedTicks: r.maxBlockedTicks,
    passGrants: r.passGrants,
    bodyTicks,
    unresolvedEvents,
    eligible:
      requested - r.morphRejected[rej + REJECT_ALREADY] - r.morphRejected[rej + REJECT_KEEPOUT],
    morphingAtEnd: r.morphingCount[TEAM_BLUE],
    emergencyGrants: r.emergencyGrants,
    emergencyDenied: r.emergencyDenied,
    emergencyReanchors: r.emergencyReanchors,
    normalSuperseded: r.normalSuperseded,
    tracker: tracker.finish(w),
    release: release.report(),
  };
}

/** One-line A.1.2 summary: escape, inherited, body-body and drift measurements. */
export function fmtA12(t: EnclosureTrial): string {
  const k = t.tracker;
  const held = outcomeCounts(k.episodes, true);
  const free = outcomeCounts(k.episodes, false);
  const oc = (c: ReturnType<typeof outcomeCounts>) =>
    `ng${c.RESOLVED_NO_GRANT}/e1 ${c.ESCAPED_1}/e2 ${c.ESCAPED_2}/ex ${c.EXHAUSTED_PERSISTENT}/end ${c.IN_PROGRESS_AT_END}/gone ${c.ENDED_NOT_SWIMMING}/mis ${c.CLEARANCE_MISMATCH}`;
  const et = (h: boolean) => {
    const e = escapeTimes(k.episodes, h);
    return `n${e.n} med ${e.median} p95 ${e.p95} max ${e.max}`;
  };
  const bb = k.bodyBody;
  const d = k.drift;
  return [
    `${t.preset.padEnd(9)} ${String(t.seed).padStart(8)}`,
    `emerg ${t.emergencyGrants} denied ${t.emergencyDenied} normal ${t.passGrants} superseded ${t.normalSuperseded}`,
    `held[${oc(held)}] free[${oc(free)}]`,
    `escape held{${et(true)}} free{${et(false)}}`,
    `physRun ${k.maxPhysRun} softPen ${k.maxSoftPenetration.toFixed(2)}`,
    `N5 ${k.maxNonInheritedUnresolved.toFixed(3)} inhUnres ${k.maxInheritedUnresolved.toFixed(3)}`,
    `inhRB pairs ${k.inheritedRB.pairs} pre ${k.inheritedRB.maxPre.toFixed(2)} I1x ${k.inheritedRB.i1Violations} inc ${k.inheritedRB.maxIncrease.toFixed(4)} dur ${k.inheritedRB.maxDuration}`,
    `bbInh pairs ${bb.inherited.pairs} steps ${bb.inherited.pairSteps} max ${bb.inherited.maxPenetration.toFixed(2)} inc ${bb.inherited.maxIncrease.toFixed(4)}`,
    `bbNew pairs ${bb.newPairs} steps ${bb.newPairSteps} max ${bb.newMaxPenetration.toFixed(2)} run ${bb.newMaxRun} done ${bb.completedPairSteps} morph ${bb.morphingPairSteps} grow ${bb.growthCreated} persist ${bb.persistentAfterCompletion} hold ${bb.holdInvolvedPairSteps}`,
    `drift holds ${d.holds} re ${d.reanchors} single ${d.maxSingle.toFixed(2)} cum ${d.maxCumulative.toFixed(2)} net ${d.maxNet.toFixed(2)} egg ${d.eggwardMean[0].toFixed(2)}/${d.eggwardMean[1].toFixed(2)} epPerHold ${d.maxEpisodesPerHold}`,
  ].join('  ');
}

function fmt(t: EnclosureTrial): string {
  return [
    t.preset.padEnd(9),
    String(t.seed).padStart(8),
    `end ${t.ended ? t.endTick : 'NO'} r${t.result}`,
    `sel ${t.selected}`,
    `req ${t.requested} elig ${t.eligible} acc ${t.accepted} cap ${t.rejectedCapacity} alr ${t.rejectedAlready} ko ${t.rejectedKeepOut}`,
    `done ${t.completed} rb ${t.rolledBack} morphEnd ${t.morphingAtEnd} stall ${t.stallTicks}`,
    `holds ${t.holds}`,
    `maxUnres ${t.maxUnresolvedTicks}`,
    `resid ${t.maxResidual.toFixed(3)}`,
    `audit set ${t.auditSettled.toFixed(3)} unres ${t.auditUnresolved.toFixed(3)} bb ${t.auditBodyBody.toFixed(3)}`,
    `viol ${t.violations} bbViol ${t.bodyBodyViolations}`,
    `keepOut ${t.keepOutViolations}`,
    `fb ${t.fallbacks}`,
    `maxBlocked ${t.maxBlockedTicks}`,
    `grants ${t.passGrants}`,
    `unresEv ${t.unresolvedEvents}`,
    `bodyTicks ${t.bodyTicks}`,
    `F1 released ${t.release.autoReleases} stillHeldRb ${t.release.stillHeldRollbacks} heldDone ${t.release.heldCompletions} expiry ${t.release.expiries} cmdEnd ${t.release.commandEnds} violations ${t.release.violations}`,
  ].join('  ');
}

const isMain = process.argv[1] !== undefined && /enclosure\.ts$/.test(process.argv[1]);
if (isMain) {
  console.log('Enclosure experiment (Codex A.1 follow-up procedure), tick', ENCLOSURE_TICK);
  const all: EnclosureTrial[] = [];
  for (const p of ENCLOSURE_PRESETS)
    for (const s of ENCLOSURE_SEEDS) {
      const t = runEnclosureTrial(p, s);
      all.push(t);
      console.log(fmt(t));
    }
  console.log('\nA.1.2 measurements');
  for (const t of all) console.log(fmtA12(t));
}
