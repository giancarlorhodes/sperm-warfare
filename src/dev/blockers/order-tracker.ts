/**
 * Read-only tracking of the player's Morph and Hold orders (app layer).
 *
 * Phases are kept distinct: requested -> queued (issued, waiting for its
 * tick; `predicted` is the controller's queue-aware prediction, never a
 * promise) -> confirmed (the simulation's own per-command record via
 * MatchController.confirmed(), read right after the step that applied it) or
 * notApplied (the step did not apply it: match decided). After confirmation
 * the CURRENT unit states are tracked separately: Morph units pending ->
 * completed / rolled back; Hold units holding -> released / expired.
 *
 * Tick boundary: afterStep() must be called after EVERY step() with the
 * commands given to that step (the main loop can run several ticks per
 * rendered frame), so no transition is missed or attributed to the wrong
 * tick.
 *
 * Attribution: same-tick Morphs are applied in seq order and a unit can only
 * start one transformation, so an accepted unit (morphing, roleChangeStep =
 * that tick) belongs to the FIRST same-tick Morph containing it. If the
 * per-command totals do not match the simulation's confirmed counts, per-unit
 * tracking for that command is dropped and only the confirmed aggregate is
 * reported (`attributed` false).
 */
import { CMD_HOLD, CMD_MORPH, ORDER_HOLD, ROLE_BLOCKER, type Command, type World } from '../../sim';
import type { MatchController, RoleFeedback } from '../../app/match-controller';
import type { HoldFilter } from './player-hold';

export type OrderPhase = 'queued' | 'confirmed' | 'notApplied';

export interface MorphRecord {
  readonly kind: 'morph';
  readonly command: Command;
  readonly predicted: RoleFeedback;
  phase: OrderPhase;
  confirmed: RoleFeedback | null;
  /** Per-unit outcome tracking is exact (else only `confirmed` is reported). */
  attributed: boolean;
  pending: number;
  completed: number;
  rolledBack: number;
  /** Unit IDs still transforming (internal). */
  readonly units: number[];
}

export interface HoldRecord {
  readonly kind: 'hold';
  readonly command: Command;
  readonly predicted: RoleFeedback;
  /** What the player filter skipped when H was pressed. */
  readonly filter: HoldFilter;
  phase: OrderPhase;
  confirmed: RoleFeedback | null;
  /** Accepted, then released by a later order in the SAME tick (e.g. H then Move while paused). */
  releasedSameTick: number;
  holdingNow: number;
  released: number;
  expired: number;
  /** Tick at which this Hold expires (command tick + Hold ticks). */
  readonly until: number;
}

export type OrderRecord = MorphRecord | HoldRecord;

/** Records kept per kind (older ones drop off). */
const KEEP = 4;

export class OrderTracker {
  private morphs: MorphRecord[] = [];
  private holds: HoldRecord[] = [];
  private frozen = false;
  /** Units attributed in the current step (scratch, cleared after use). */
  private mark: Uint8Array;
  private marked: number[] = [];
  /** Incremented whenever a record or count changes (cheap change detection for the panel). */
  version = 0;

  constructor(
    private world: World,
    private readonly controller: MatchController,
  ) {
    this.mark = new Uint8Array(world.capacity);
  }

  get isFrozen(): boolean {
    return this.frozen;
  }

  /** The world was replaced (population change). */
  setWorld(world: World): void {
    this.world = world;
    this.mark = new Uint8Array(world.capacity);
    this.reset();
  }

  /** Restart / new world: forget every record, including commands still queued. */
  reset(): void {
    this.morphs = [];
    this.holds = [];
    this.frozen = false;
    this.marked.length = 0;
    this.mark.fill(0);
    this.version++;
  }

  /** The match is decided: keep the final outcomes, stop tracking. */
  freeze(): void {
    if (!this.frozen) {
      this.frozen = true;
      this.version++;
    }
  }

  get lastMorph(): MorphRecord | null {
    return this.morphs.length ? this.morphs[this.morphs.length - 1] : null;
  }

  get lastHold(): HoldRecord | null {
    return this.holds.length ? this.holds[this.holds.length - 1] : null;
  }

  /** Most recent Morph records, oldest first. */
  get morphRecords(): readonly MorphRecord[] {
    return this.morphs;
  }

  get holdRecords(): readonly HoldRecord[] {
    return this.holds;
  }

  /** A Morph command was issued (queued). */
  noteMorph(command: Command, predicted: RoleFeedback): MorphRecord | null {
    if (this.frozen) return null;
    const rec: MorphRecord = {
      kind: 'morph',
      command,
      predicted,
      phase: 'queued',
      confirmed: null,
      attributed: false,
      pending: 0,
      completed: 0,
      rolledBack: 0,
      units: [],
    };
    this.morphs.push(rec);
    if (this.morphs.length > KEEP) this.morphs.shift();
    this.version++;
    return rec;
  }

  /** A Hold command was issued (queued) for the filtered IDs. */
  noteHold(command: Command, predicted: RoleFeedback, filter: HoldFilter): HoldRecord | null {
    if (this.frozen) return null;
    const w = this.world;
    const holdTicks = Math.max(1, Math.round(w.config.roles.hold.seconds * w.config.sim.tickRate));
    const rec: HoldRecord = {
      kind: 'hold',
      command,
      predicted,
      filter,
      phase: 'queued',
      confirmed: null,
      releasedSameTick: 0,
      holdingNow: 0,
      released: 0,
      expired: 0,
      until: command.tick + holdTicks,
    };
    this.holds.push(rec);
    if (this.holds.length > KEEP) this.holds.shift();
    this.version++;
    return rec;
  }

  /**
   * Call after every step(world, applied). Reads the outcome records of the
   * commands applied in that step, then advances the unit states of every
   * confirmed record. Runs even if the step decided the match, so the final
   * outcomes are captured before freeze().
   */
  afterStep(applied: readonly Command[]): void {
    if (this.frozen) return;
    const w = this.world;
    const appliedTick = w.tick - 1;
    let changed = false;
    // 1. Confirm the commands of this step, in seq order (the simulation's order).
    if (applied.length > 0) {
      const order = applied.slice().sort((a, b) => a.seq - b.seq);
      for (const cmd of order) {
        if (cmd.kind === CMD_MORPH) {
          changed = this.confirmMorph(cmd, appliedTick) || changed;
        } else if (cmd.kind === CMD_HOLD) {
          changed = this.confirmHold(cmd) || changed;
        }
      }
      for (const i of this.marked) this.mark[i] = 0;
      this.marked.length = 0;
    }
    // 2. Advance the unit states of every confirmed record.
    const r = w.roles;
    for (const rec of this.morphs) {
      if (rec.phase !== 'confirmed' || !rec.attributed || rec.units.length === 0) continue;
      const units = rec.units;
      let k = 0;
      while (k < units.length) {
        const i = units[k];
        if (r.morphing[i] === 1) {
          k++;
          continue;
        }
        if (r.role[i] === ROLE_BLOCKER) rec.completed++;
        else rec.rolledBack++;
        rec.pending--;
        units[k] = units[units.length - 1];
        units.pop();
        changed = true;
      }
    }
    for (const rec of this.holds) {
      if (rec.phase !== 'confirmed' || rec.holdingNow === 0) continue;
      const now = this.countHolding(rec);
      if (now < rec.holdingNow) {
        const ended = rec.holdingNow - now;
        if (w.tick >= rec.until) rec.expired += ended;
        else rec.released += ended;
        rec.holdingNow = now;
        changed = true;
      }
    }
    if (changed) this.version++;
  }

  private findMorph(cmd: Command): MorphRecord | null {
    for (const rec of this.morphs) if (rec.command === cmd) return rec;
    return null;
  }

  private findHold(cmd: Command): HoldRecord | null {
    for (const rec of this.holds) if (rec.command === cmd) return rec;
    return null;
  }

  private confirmMorph(cmd: Command, appliedTick: number): boolean {
    const w = this.world;
    const r = w.roles;
    const rec = this.findMorph(cmd);
    // Attribute accepted units to this command, unless an earlier same-tick
    // Morph (lower seq) already took them. Done for untracked commands too, so
    // a later command can never claim a unit an earlier one converted.
    let count = 0;
    const units: number[] = [];
    for (let k = 0; k < cmd.ids.length; k++) {
      const i = cmd.ids[k];
      if (i < 0 || i >= w.capacity || this.mark[i] === 1) continue;
      if (w.team[i] !== cmd.team) continue;
      if (r.morphing[i] === 1 && r.roleChangeStep[i] === appliedTick) {
        this.mark[i] = 1;
        this.marked.push(i);
        units.push(i);
        count++;
      }
    }
    if (!rec) return false;
    const conf = this.controller.confirmed(cmd);
    if (!conf) {
      rec.phase = 'notApplied';
      return true;
    }
    rec.phase = 'confirmed';
    rec.confirmed = conf;
    rec.attributed = count === conf.accepted;
    if (rec.attributed) {
      rec.units.push(...units);
      rec.pending = units.length;
    }
    return true;
  }

  private confirmHold(cmd: Command): boolean {
    const rec = this.findHold(cmd);
    if (!rec) return false;
    const conf = this.controller.confirmed(cmd);
    if (!conf) {
      rec.phase = 'notApplied';
      return true;
    }
    rec.phase = 'confirmed';
    rec.confirmed = conf;
    // Accepted by the simulation (authoritative), then possibly released by a
    // later Move / Resume in the same tick: never reported as a rejection.
    const now = this.countHolding(rec);
    rec.holdingNow = now;
    rec.releasedSameTick = Math.max(0, conf.accepted - now);
    return true;
  }

  /** Units of this Hold command still holding under THIS Hold (same expiry tick). */
  private countHolding(rec: HoldRecord): number {
    const o = this.world.orders;
    const ids = rec.command.ids;
    let n = 0;
    for (let k = 0; k < ids.length; k++) {
      const i = ids[k];
      if (
        i >= 0 &&
        i < this.world.capacity &&
        o.order[i] === ORDER_HOLD &&
        o.holdUntil[i] === rec.until
      ) {
        n++;
      }
    }
    return n;
  }
}
