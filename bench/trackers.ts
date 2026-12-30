/**
 * Read-only measurement trackers for Corrective Checkpoint A.1.2 (Codex
 * A12-01 .. A12-05). Never called by step(): benches and tests call
 * `observe(world)` after every step (and `begin(world)` before the first), so
 * everything here measures the FINAL STORED positions and radii of each step.
 * Brute force (O(N * bodies) per step); allocates freely (not a hot path).
 *
 * - Passage / escape (R3): physical overlap with every relevant body, with no
 *   obstructsAt filter, so penetration during an approved soft window is
 *   visible; enclosure episodes are read from the simulation's own episode
 *   state and classified independently by physical clearance.
 * - Inherited overlap (R4, A12-03): a pair is inherited only if it already
 *   overlapped above contactSlack in the geometry immediately BEFORE the Morph
 *   acceptance (the stored state after the previous step). An overlap created
 *   during the acceptance step is new. Status ends at the first step the pair
 *   is within slack.
 * - Body-body categories (R5, A12-05) and Hold re-anchor drift (A12-04).
 */
import { ROLES } from '../src/config';
import {
  applyCommands,
  ENC_EXHAUSTED,
  ENC_NONE,
  NO_COMMANDS,
  obstructsAt,
  ORDER_HOLD,
  ORDER_MOVE,
  ORDER_NONE,
  ORDER_RECOVER,
  PASS_EMERGENCY,
  RESULT_NONE,
  ROLE_BLOCKER,
  STATE_SWIMMING,
  step as simStep,
  type Command,
  type World,
} from '../src/sim';

/** Float32 storage tolerance on a distance (positions < 4096; FC1). */
export const GEOM_EPS = 2e-4;
/** Approved provisional ceilings (A.1.2). */
export const X2_PHYS_RUN = 70;
export const BB_NEW_MAX = 5;
export const BB_RUN_MAX = 10;

export type EpisodeOutcome =
  | 'RESOLVED_NO_GRANT'
  | 'ESCAPED_1'
  | 'ESCAPED_2'
  | 'EXHAUSTED_PERSISTENT'
  | 'IN_PROGRESS_AT_END'
  | 'ENDED_NOT_SWIMMING'
  /** The simulation closed the episode while this audit still measures overlap > slack (must be 0). */
  | 'CLEARANCE_MISMATCH';

export interface EpisodeRecord {
  readonly unit: number;
  readonly start: number;
  held: boolean;
  grants: number[];
  denied: boolean;
  peakHard: number;
  peakSoft: number;
  expiredOverlapping: number;
  end: number;
  outcome: EpisodeOutcome;
}

interface InheritedPair {
  readonly a: number;
  readonly b: number;
  readonly pre: number;
  endAccept: number;
  lastHard: number;
  max: number;
  duration: number;
  /** Largest increase between consecutive hard steps (I2 / BB-W). */
  maxIncrease: number;
}

interface BodyPairRun {
  run: number;
  maxRun: number;
  max: number;
  completedRun: number;
}

interface HoldDrift {
  readonly ox: number;
  readonly oy: number;
  lastX: number;
  lastY: number;
  reanchors: number;
  cumulative: number;
  maxSingle: number;
  episodes: number;
}

export interface TrackerReport {
  episodes: EpisodeRecord[];
  /** Longest run of consecutive steps any Racer overlapped a relevant body > slack (hard or soft). */
  maxPhysRun: number;
  /** Largest physical overlap of a Racer inside a soft window. */
  maxSoftPenetration: number;
  /** Largest unresolved overlap on a NON-inherited pair (N5). */
  maxNonInheritedUnresolved: number;
  /** Largest unresolved overlap on an inherited pair (Open, HD-R4). */
  maxInheritedUnresolved: number;
  inheritedRB: {
    pairs: number;
    maxPre: number;
    i1Violations: number;
    maxIncrease: number;
    maxDuration: number;
  };
  bodyBody: {
    inherited: {
      pairs: number;
      pairSteps: number;
      maxPenetration: number;
      maxIncrease: number;
      maxRun: number;
    };
    newPairs: number;
    newPairSteps: number;
    newMaxPenetration: number;
    newMaxRun: number;
    completedPairSteps: number;
    morphingPairSteps: number;
    growthCreated: number;
    /** Longest run above slack of a NON-inherited pair after both completed (BB-P). */
    persistentAfterCompletion: number;
    holdInvolvedPairSteps: number;
  };
  drift: {
    holds: number;
    reanchors: number;
    maxSingle: number;
    maxCumulative: number;
    maxNet: number;
    /** Mean net displacement towards the egg over re-anchored Holds, per team (wu). */
    eggwardMean: [number, number];
    maxEpisodesPerHold: number;
  };
}

function median(a: number[]): number {
  if (a.length === 0) return Number.NaN;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor((s.length - 1) / 2)];
}
function pct(a: number[], p: number): number {
  if (a.length === 0) return Number.NaN;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)];
}

/** Escape-time distribution (steps from first grant to clearance) of ESCAPED episodes. */
export function escapeTimes(eps: readonly EpisodeRecord[], held: boolean) {
  const t = eps
    .filter((e) => e.held === held && (e.outcome === 'ESCAPED_1' || e.outcome === 'ESCAPED_2'))
    .map((e) => e.end - e.grants[0]);
  return { n: t.length, median: median(t), p95: pct(t, 0.95), max: t.length ? Math.max(...t) : 0 };
}

export class GeometryTracker {
  private readonly cap: number;
  private readonly slack = ROLES.blocker.contactSlack;
  private preX: Float64Array;
  private preY: Float64Array;
  private preR: Float64Array;
  private physRun: Int32Array;
  private lastSoftOver: Uint8Array;
  private prevInWindow: Uint8Array;
  private prevEnc: Uint8Array;
  private prevEmerg: Uint8Array;
  private readonly open = new Map<number, EpisodeRecord>();
  private readonly rb = new Map<number, InheritedPair>();
  private readonly bbInh = new Map<number, InheritedPair>();
  private readonly bbRun = new Map<number, BodyPairRun>();
  private readonly holds = new Map<string, HoldDrift>();
  readonly report: TrackerReport;
  private rbAll: InheritedPair[] = [];
  private bbInhAll: InheritedPair[] = [];
  private newPairKeys = new Set<number>();

  constructor(capacity: number) {
    this.cap = capacity;
    this.preX = new Float64Array(capacity);
    this.preY = new Float64Array(capacity);
    this.preR = new Float64Array(capacity);
    this.physRun = new Int32Array(capacity);
    this.lastSoftOver = new Uint8Array(capacity);
    this.prevInWindow = new Uint8Array(capacity);
    this.prevEnc = new Uint8Array(capacity);
    this.prevEmerg = new Uint8Array(capacity);
    this.report = {
      episodes: [],
      maxPhysRun: 0,
      maxSoftPenetration: 0,
      maxNonInheritedUnresolved: 0,
      maxInheritedUnresolved: 0,
      inheritedRB: { pairs: 0, maxPre: 0, i1Violations: 0, maxIncrease: 0, maxDuration: 0 },
      bodyBody: {
        inherited: { pairs: 0, pairSteps: 0, maxPenetration: 0, maxIncrease: 0, maxRun: 0 },
        newPairs: 0,
        newPairSteps: 0,
        newMaxPenetration: 0,
        newMaxRun: 0,
        completedPairSteps: 0,
        morphingPairSteps: 0,
        growthCreated: 0,
        persistentAfterCompletion: 0,
        holdInvolvedPairSteps: 0,
      },
      drift: {
        holds: 0,
        reanchors: 0,
        maxSingle: 0,
        maxCumulative: 0,
        maxNet: 0,
        eggwardMean: [0, 0],
        maxEpisodesPerHold: 0,
      },
    };
  }

  /** Snapshot of the geometry before the first step (pre-acceptance for step 0). */
  begin(w: World): void {
    this.snapshot(w);
  }

  private snapshot(w: World): void {
    for (let i = 0; i < this.cap; i++) {
      this.preX[i] = w.posX[i];
      this.preY[i] = w.posY[i];
      this.preR[i] = w.roles.radius[i];
    }
  }

  private overlap(w: World, a: number, b: number): number {
    const r = w.roles.radius;
    return r[a] + r[b] - Math.hypot(w.posX[a] - w.posX[b], w.posY[a] - w.posY[b]);
  }

  private preOverlap(a: number, b: number): number {
    return (
      this.preR[a] +
      this.preR[b] -
      Math.hypot(this.preX[a] - this.preX[b], this.preY[a] - this.preY[b])
    );
  }

  private relevant(w: World, s: number, j: number): boolean {
    return w.team[s] !== w.team[j] || w.config.roles.blocker.obstructsFriendly;
  }

  /** Call after every step(). */
  observe(w: World): void {
    const r = w.roles;
    const t = w.tick - 1;
    const n = this.cap;
    const slack = this.slack;
    const swim = (i: number) => w.alive[i] === 1 && w.state[i] === 0;
    const bodies: number[] = [];
    for (let i = 0; i < n; i++) if (r.body[i] === 1 && swim(i)) bodies.push(i);

    // --- New acceptances in this step: inherited pairs from the PRE-acceptance snapshot.
    for (const s of bodies) {
      if (r.morphing[s] !== 1 || r.roleChangeStep[s] !== t) continue;
      for (let j = 0; j < n; j++) {
        if (j === s || !swim(j)) continue;
        const pre = this.preOverlap(s, j);
        if (pre <= slack + GEOM_EPS) continue;
        const now = this.overlap(w, s, j);
        if (r.body[j] === 0) {
          if (!this.relevant(w, s, j)) continue;
          const p: InheritedPair = {
            a: s,
            b: j,
            pre,
            endAccept: now,
            lastHard: now,
            max: now,
            duration: 1,
            maxIncrease: 0,
          };
          if (now > pre + GEOM_EPS) this.report.inheritedRB.i1Violations++;
          this.rb.set(s * n + j, p);
          this.rbAll.push(p);
        } else {
          const key = Math.min(s, j) * n + Math.max(s, j);
          if (this.bbInh.has(key)) continue;
          const p: InheritedPair = {
            a: s,
            b: j,
            pre,
            endAccept: now,
            lastHard: now,
            max: now,
            duration: 1,
            maxIncrease: 0,
          };
          this.bbInh.set(key, p);
          this.bbInhAll.push(p);
        }
      }
    }

    // --- Racers: physical overlap, inherited pairs, N5, episodes.
    for (let j = 0; j < n; j++) {
      if (r.body[j] === 1 || !swim(j)) {
        const gone = this.open.get(j);
        if (gone) {
          gone.end = t;
          gone.outcome = 'ENDED_NOT_SWIMMING';
          this.open.delete(j);
        }
        this.physRun[j] = 0;
        this.prevInWindow[j] = 0;
        this.prevEnc[j] = ENC_NONE;
        this.prevEmerg[j] = 0;
        continue;
      }
      let phys = 0;
      for (const s of bodies) {
        if (!this.relevant(w, s, j)) continue;
        const o = this.overlap(w, s, j);
        if (o > phys) phys = o;
        const key = s * n + j;
        const inh = this.rb.get(key);
        const hard = obstructsAt(w, s, j, t);
        if (inh && r.roleChangeStep[s] !== t) {
          if (o <= slack + GEOM_EPS) {
            this.rb.delete(key);
          } else {
            inh.duration++;
            if (o > inh.max) inh.max = o;
            if (hard) {
              const inc = o - inh.lastHard;
              if (inc > inh.maxIncrease) inh.maxIncrease = inc;
              inh.lastHard = o;
            }
          }
        }
        if (hard && r.unresolvedTicks[j] > 0 && o > 0) {
          if (this.rb.has(key)) {
            if (o > this.report.maxInheritedUnresolved) this.report.maxInheritedUnresolved = o;
          } else if (o > this.report.maxNonInheritedUnresolved) {
            this.report.maxNonInheritedUnresolved = o;
          }
        }
      }
      const over = phys > slack + GEOM_EPS;
      this.physRun[j] = over ? this.physRun[j] + 1 : 0;
      if (this.physRun[j] > this.report.maxPhysRun) this.report.maxPhysRun = this.physRun[j];
      const inWin = r.passUntil[j] > t && r.passFrom[j] <= t ? 1 : 0;
      if (inWin && phys > this.report.maxSoftPenetration) this.report.maxSoftPenetration = phys;

      // Episodes (simulation state, classified by physical clearance here).
      const enc = r.encState[j];
      let ep = this.open.get(j);
      if (this.prevEnc[j] === ENC_NONE && enc !== ENC_NONE) {
        ep = {
          unit: j,
          start: t,
          held: w.orders.order[j] === ORDER_HOLD,
          grants: [],
          denied: false,
          peakHard: 0,
          peakSoft: 0,
          expiredOverlapping: 0,
          end: -1,
          outcome: 'IN_PROGRESS_AT_END',
        };
        this.open.set(j, ep);
        this.report.episodes.push(ep);
      }
      if (ep) {
        if (w.orders.order[j] === ORDER_HOLD) ep.held = true;
        if (r.emergCount[j] > this.prevEmerg[j] && r.passKind[j] === PASS_EMERGENCY) {
          ep.grants.push(r.passFrom[j]);
        }
        if (enc === ENC_EXHAUSTED) ep.denied = true;
        if (inWin) {
          if (phys > ep.peakSoft) ep.peakSoft = phys;
        } else if (phys > ep.peakHard) ep.peakHard = phys;
        if (this.prevInWindow[j] === 1 && !inWin && this.lastSoftOver[j] === 1)
          ep.expiredOverlapping++;
        if (enc === ENC_NONE) {
          ep.end = t;
          ep.outcome = over
            ? 'CLEARANCE_MISMATCH'
            : ep.grants.length === 0
              ? 'RESOLVED_NO_GRANT'
              : ep.grants.length === 1
                ? 'ESCAPED_1'
                : 'ESCAPED_2';
          this.open.delete(j);
        }
      }
      this.lastSoftOver[j] = inWin && over ? 1 : 0;
      this.prevInWindow[j] = inWin;
      this.prevEnc[j] = enc;
      this.prevEmerg[j] = r.emergCount[j];

      // Hold re-anchor drift (A12-04): one record per Hold command (unit + holdUntil).
      if (w.orders.order[j] === ORDER_HOLD) {
        const hk = `${j}:${w.orders.holdUntil[j]}`;
        let h = this.holds.get(hk);
        if (!h) {
          h = {
            ox: w.orders.slotX[j],
            oy: w.orders.slotY[j],
            lastX: w.orders.slotX[j],
            lastY: w.orders.slotY[j],
            reanchors: 0,
            cumulative: 0,
            maxSingle: 0,
            episodes: 0,
          };
          this.holds.set(hk, h);
        }
        if (ep && ep.start === t) h.episodes++;
        const sx = w.orders.slotX[j];
        const sy = w.orders.slotY[j];
        if (sx !== h.lastX || sy !== h.lastY) {
          const d = Math.hypot(sx - h.lastX, sy - h.lastY);
          h.reanchors++;
          h.cumulative += d;
          if (d > h.maxSingle) h.maxSingle = d;
          h.lastX = sx;
          h.lastY = sy;
        }
      }
    }

    // --- Body-body pairs.
    const bb = this.report.bodyBody;
    for (let x = 0; x < bodies.length; x++) {
      for (let y = x + 1; y < bodies.length; y++) {
        const a = bodies[x];
        const b = bodies[y];
        const key = a * n + b;
        const o = this.overlap(w, a, b);
        const inh = this.bbInh.get(key);
        if (inh && r.roleChangeStep[a] !== t && r.roleChangeStep[b] !== t) {
          if (o <= slack + GEOM_EPS) this.bbInh.delete(key);
          else {
            inh.duration++;
            const inc = o - inh.lastHard;
            if (inc > inh.maxIncrease) inh.maxIncrease = inc;
            inh.lastHard = o;
            if (o > inh.max) inh.max = o;
          }
        }
        const over = o > slack + GEOM_EPS;
        let run = this.bbRun.get(key);
        if (!over) {
          if (run) {
            run.run = 0;
            run.completedRun = 0;
          }
          continue;
        }
        if (this.bbInh.has(key)) {
          bb.inherited.pairSteps++;
          if (o > bb.inherited.maxPenetration) bb.inherited.maxPenetration = o;
          continue;
        }
        if (!run) {
          run = { run: 0, maxRun: 0, max: 0, completedRun: 0 };
          this.bbRun.set(key, run);
        }
        if (!this.newPairKeys.has(key)) {
          this.newPairKeys.add(key);
          bb.newPairs++;
        }
        bb.newPairSteps++;
        run.run++;
        if (run.run > run.maxRun) run.maxRun = run.run;
        if (o > run.max) run.max = o;
        if (o > bb.newMaxPenetration) bb.newMaxPenetration = o;
        if (run.run > bb.newMaxRun) bb.newMaxRun = run.run;
        const done = (i: number) => r.role[i] === ROLE_BLOCKER && r.morphing[i] === 0;
        if (done(a) && done(b)) {
          bb.completedPairSteps++;
          run.completedRun++;
          if (run.completedRun > bb.persistentAfterCompletion)
            bb.persistentAfterCompletion = run.completedRun;
        } else {
          run.completedRun = 0;
          bb.morphingPairSteps++;
        }
        if (r.radius[a] > this.preR[a] || r.radius[b] > this.preR[b]) {
          if (o > this.preOverlap(a, b) + GEOM_EPS) bb.growthCreated++;
        }
        if (w.orders.order[a] === ORDER_HOLD || w.orders.order[b] === ORDER_HOLD)
          bb.holdInvolvedPairSteps++;
      }
    }
    this.snapshot(w);
  }

  /** Closes open records at match end and fills the summary. */
  finish(w: World): TrackerReport {
    const rep = this.report;
    for (const ep of this.open.values()) {
      ep.outcome =
        w.roles.encState[ep.unit] === ENC_EXHAUSTED || ep.denied
          ? 'EXHAUSTED_PERSISTENT'
          : 'IN_PROGRESS_AT_END';
    }
    const ir = rep.inheritedRB;
    ir.pairs = this.rbAll.length;
    for (const p of this.rbAll) {
      ir.maxPre = Math.max(ir.maxPre, p.pre);
      ir.maxIncrease = Math.max(ir.maxIncrease, p.maxIncrease);
      ir.maxDuration = Math.max(ir.maxDuration, p.duration);
    }
    const bi = rep.bodyBody.inherited;
    bi.pairs = this.bbInhAll.length;
    for (const p of this.bbInhAll) {
      bi.maxIncrease = Math.max(bi.maxIncrease, p.maxIncrease);
      bi.maxRun = Math.max(bi.maxRun, p.duration);
    }
    const d = rep.drift;
    const egg: [number[], number[]] = [[], []];
    for (const [k, h] of this.holds) {
      d.holds++;
      d.maxEpisodesPerHold = Math.max(d.maxEpisodesPerHold, h.episodes);
      if (h.reanchors === 0) continue;
      d.reanchors += h.reanchors;
      d.maxSingle = Math.max(d.maxSingle, h.maxSingle);
      d.maxCumulative = Math.max(d.maxCumulative, h.cumulative);
      d.maxNet = Math.max(d.maxNet, Math.hypot(h.lastX - h.ox, h.lastY - h.oy));
      const u = Number(k.split(':')[0]);
      const ex = w.arena.eggX;
      const ey = w.arena.eggY;
      const toward = Math.hypot(h.ox - ex, h.oy - ey) - Math.hypot(h.lastX - ex, h.lastY - ey);
      egg[w.team[u]].push(toward);
    }
    d.eggwardMean = [
      egg[0].length ? egg[0].reduce((a, b) => a + b, 0) / egg[0].length : 0,
      egg[1].length ? egg[1].reduce((a, b) => a + b, 0) / egg[1].length : 0,
    ];
    return rep;
  }
}

/** Counts of episode outcomes. */
export function outcomeCounts(
  eps: readonly EpisodeRecord[],
  held?: boolean,
): Record<EpisodeOutcome, number> {
  const c: Record<EpisodeOutcome, number> = {
    RESOLVED_NO_GRANT: 0,
    ESCAPED_1: 0,
    ESCAPED_2: 0,
    EXHAUSTED_PERSISTENT: 0,
    IN_PROGRESS_AT_END: 0,
    ENDED_NOT_SWIMMING: 0,
    CLEARANCE_MISMATCH: 0,
  };
  for (const e of eps) if (held === undefined || e.held === held) c[e.outcome]++;
  return c;
}

// ---------------------------------------------------------------- F1 release observer

/** Classes of the ReleaseObserver (A.1.3 Stage 5, Codex C2). */
export type ReleaseClass =
  | 'AUTO_RELEASE'
  | 'STILL_HELD_ROLLBACK'
  | 'EXPIRY'
  | 'COMMAND_END'
  | 'HELD_COMPLETION'
  | 'FREE_ROLLBACK'
  | 'GONE'
  | 'VIOLATION';

export interface ReleaseEvent {
  readonly tick: number;
  readonly unit: number;
  readonly cls: ReleaseClass;
  readonly detail: string;
}

export interface ReleaseReport {
  /** Paired Holds released because their Morph rolled back (F1). */
  readonly autoReleases: number;
  /** Rolled-back units whose (independent, unpaired) Hold was kept. */
  readonly stillHeldRollbacks: number;
  /** Natural Hold expiries. */
  readonly expiries: number;
  /** Holds ended by an accepted Move/Resume command (command phase). */
  readonly commandEnds: number;
  /** Successful Morphs whose Hold was kept. */
  readonly heldCompletions: number;
  /** Rollbacks of units without a Hold. */
  readonly freeRollbacks: number;
  readonly gone: number;
  /** Must be 0: unexplained Hold ends, wrong cooldowns, broken invariants or counters. */
  readonly violations: number;
  readonly firstViolation: string | null;
  /** Every non-trivial event (capped), for per-unit explanations. */
  readonly trace: readonly ReleaseEvent[];
}

const TRACE_CAP = 8192;

/**
 * Read-only observer of F1 automatic Hold releases (A.1.3 Stage 5). Benches
 * and tests call `step(world, commands)` instead of the simulation's step:
 * it runs applyCommands, snapshots the state AFTER the command phase, then
 * step(world, NO_COMMANDS). That is exactly what step(world, commands) does
 * (commands are its first action), so the simulation is unchanged; the split
 * only lets the observer separate command effects from step effects. Because
 * the snapshot is taken after every command was applied, a command that was
 * rejected, unauthorised or inapplicable for a unit has no effect on the
 * classification: only actual state changes count.
 *
 * Per unit that held or morphed after the command phase, the step outcome is
 * classified (ReleaseClass); everything else is a VIOLATION. Invariants
 * (paired => ORDER_HOLD and morphing) and the holding / active / activeMoves
 * counters are checked after every step. O(capacity) per step, preallocated
 * typed arrays; events are only allocated when something happens.
 */
export class ReleaseObserver {
  private readonly preCmdHold: Uint8Array;
  private readonly hold: Uint8Array;
  private readonly paired: Uint8Array;
  private readonly morphing: Uint8Array;
  private readonly holdUntil: Int32Array;
  private readonly cooldown: Int32Array;
  private tick = 0;
  private counts = {
    autoReleases: 0,
    stillHeldRollbacks: 0,
    expiries: 0,
    commandEnds: 0,
    heldCompletions: 0,
    freeRollbacks: 0,
    gone: 0,
    violations: 0,
  };
  private firstViolation: string | null = null;
  private readonly trace: ReleaseEvent[] = [];

  constructor(capacity: number) {
    this.preCmdHold = new Uint8Array(capacity);
    this.hold = new Uint8Array(capacity);
    this.paired = new Uint8Array(capacity);
    this.morphing = new Uint8Array(capacity);
    this.holdUntil = new Int32Array(capacity);
    this.cooldown = new Int32Array(capacity);
  }

  /** Same effect on the world as step(world, commands). */
  step(world: World, commands: readonly Command[] = NO_COMMANDS): void {
    if (world.match.result !== RESULT_NONE) {
      simStep(world, commands);
      return;
    }
    this.beforeCommands(world);
    if (commands.length > 0) applyCommands(world, commands);
    this.afterCommands(world);
    simStep(world, NO_COMMANDS);
    this.afterStep(world);
  }

  beforeCommands(world: World): void {
    const o = world.orders;
    for (let i = 0; i < world.capacity; i++) this.preCmdHold[i] = o.order[i] === ORDER_HOLD ? 1 : 0;
  }

  afterCommands(world: World): void {
    const o = world.orders;
    const cd = cooldownTicks(world);
    this.tick = world.tick;
    for (let i = 0; i < world.capacity; i++) {
      const h = o.order[i] === ORDER_HOLD ? 1 : 0;
      this.hold[i] = h;
      this.paired[i] = o.paired[i];
      this.morphing[i] = world.roles.morphing[i];
      this.holdUntil[i] = o.holdUntil[i];
      this.cooldown[i] = o.holdCooldownUntil[i];
      if (this.preCmdHold[i] === 1 && h === 0) {
        // Ended by an accepted command (Move supersedes / Resume cancels): one cooldown.
        if (o.holdCooldownUntil[i] === world.tick + cd) this.event(i, 'COMMAND_END', '');
        else this.violation(i, `command-phase Hold end with cooldown ${o.holdCooldownUntil[i]}`);
      }
    }
  }

  afterStep(world: World): void {
    const o = world.orders;
    const r = world.roles;
    const t = this.tick;
    const cd = cooldownTicks(world);
    for (let i = 0; i < world.capacity; i++) {
      const held = this.hold[i] === 1;
      const wasMorphing = this.morphing[i] === 1;
      if (!held && !wasMorphing) continue;
      const rolled = wasMorphing && r.morphing[i] === 0 && r.role[i] !== ROLE_BLOCKER;
      const completed = wasMorphing && r.role[i] === ROLE_BLOCKER;
      const nowHold = o.order[i] === ORDER_HOLD;
      if (world.alive[i] === 0 || world.state[i] !== STATE_SWIMMING) {
        this.event(i, 'GONE', '');
        continue;
      }
      if (!held) {
        if (rolled) this.event(i, 'FREE_ROLLBACK', '');
        continue;
      }
      if (this.holdUntil[i] <= t + 1) {
        // updateOrders expiry (runs before the Morph passes, so it also wins over a rollback).
        if (!nowHold && o.holdCooldownUntil[i] === this.holdUntil[i] + cd) {
          this.event(i, 'EXPIRY', rolled ? 'rolled back in the expiry step' : '');
        } else this.violation(i, 'expiry step without a single natural-expiry cooldown');
        continue;
      }
      if (rolled) {
        if (this.paired[i] === 1) {
          const ord = o.order[i];
          if ((ord === ORDER_NONE || ord === ORDER_RECOVER) && o.holdCooldownUntil[i] === t + cd) {
            this.event(i, 'AUTO_RELEASE', `order ${ord}`);
          } else {
            this.violation(i, `paired rollback: order ${ord}, cooldown ${o.holdCooldownUntil[i]}`);
          }
        } else if (
          nowHold &&
          o.holdUntil[i] === this.holdUntil[i] &&
          o.holdCooldownUntil[i] === this.cooldown[i]
        ) {
          this.event(i, 'STILL_HELD_ROLLBACK', '');
        } else this.violation(i, 'independent Hold released on rollback');
        continue;
      }
      if (completed) {
        if (nowHold && o.paired[i] === 0) this.event(i, 'HELD_COMPLETION', '');
        else this.violation(i, 'completed Morph lost its Hold or kept its pairing');
        continue;
      }
      if (!nowHold || o.holdUntil[i] !== this.holdUntil[i]) {
        this.violation(i, 'Hold ended or changed without expiry, command or rollback');
      }
    }
    this.checkInvariants(world);
  }

  private checkInvariants(world: World): void {
    const o = world.orders;
    let active = 0;
    let h0 = 0;
    let h1 = 0;
    let m0 = 0;
    let m1 = 0;
    for (let i = 0; i < world.capacity; i++) {
      const ord = o.order[i];
      if (ord !== ORDER_NONE) active++;
      if (ord === ORDER_HOLD) {
        if (world.team[i] === 0) h0++;
        else h1++;
      }
      if (ord === ORDER_MOVE) {
        if (world.team[i] === 0) m0++;
        else m1++;
      }
      if (o.paired[i] === 1 && (ord !== ORDER_HOLD || world.roles.morphing[i] !== 1)) {
        this.violation(i, 'paired without ORDER_HOLD and morphing');
      }
    }
    if (active !== o.active) this.violation(-1, `active ${o.active} != ${active}`);
    if (h0 !== o.holding[0] || h1 !== o.holding[1]) {
      this.violation(-1, `holding ${o.holding[0]}/${o.holding[1]} != ${h0}/${h1}`);
    }
    if (m0 !== o.activeMoves[0] || m1 !== o.activeMoves[1]) {
      this.violation(-1, `activeMoves ${o.activeMoves[0]}/${o.activeMoves[1]} != ${m0}/${m1}`);
    }
  }

  private event(unit: number, cls: ReleaseClass, detail: string): void {
    switch (cls) {
      case 'AUTO_RELEASE':
        this.counts.autoReleases++;
        break;
      case 'STILL_HELD_ROLLBACK':
        this.counts.stillHeldRollbacks++;
        break;
      case 'EXPIRY':
        this.counts.expiries++;
        break;
      case 'COMMAND_END':
        this.counts.commandEnds++;
        break;
      case 'HELD_COMPLETION':
        this.counts.heldCompletions++;
        break;
      case 'FREE_ROLLBACK':
        this.counts.freeRollbacks++;
        break;
      case 'GONE':
        this.counts.gone++;
        break;
      case 'VIOLATION':
        this.counts.violations++;
        break;
    }
    if (this.trace.length < TRACE_CAP) this.trace.push({ tick: this.tick, unit, cls, detail });
  }

  private violation(unit: number, detail: string): void {
    if (this.firstViolation === null)
      this.firstViolation = `tick ${this.tick} unit ${unit}: ${detail}`;
    this.event(unit, 'VIOLATION', detail);
  }

  report(): ReleaseReport {
    return { ...this.counts, firstViolation: this.firstViolation, trace: this.trace };
  }
}

function cooldownTicks(world: World): number {
  return Math.round(world.config.roles.hold.cooldownSeconds * world.config.sim.tickRate);
}
