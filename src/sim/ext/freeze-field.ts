/**
 * Checkpoint B.1 (development-only prototype): Teleporting Blockers and
 * freeze fields, as an opt-in StepExtension (sim/step.ts).
 *
 * ISOLATION: imported only by the B.1 development prototype (a dynamic import behind
 * import.meta.env.DEV) and by tests; not exported from src/sim/index.ts, so
 * production builds tree-shake it away. Pure simulation code: imports only
 * src/sim and src/config, no randomness, clocks or DOM.
 *
 * Lifecycle (decisions D1-D10, Revision 2):
 * - The legacy Morph (CMD_MORPH) is unchanged. In the step a Morph completes
 *   (role becomes BLOCKER in updateMorphs), beforeTick moves the unit to
 *   STATE_STAGED ("Ready"): every movement, contact, order and victory pass
 *   skips non-swimming units, so it is stationary and non-solid, cannot score
 *   and rejects Move/Hold/Resume IDs (OUTCOME_INVALID). No swimming-Blocker
 *   step ever exists.
 * - A DeployCommand (afterCommands, after every core command of the tick)
 *   teleports one Ready Blocker of its team to a valid target BEFORE the
 *   prev snapshot (zero-length swept path) and opens a field there for
 *   lifetime ticks (steps t .. t+lifetime-1). The field ignores tissue.
 * - Capture (beforeTick of each active step, fields in ascending slot order):
 *   an enemy alive swimming Racer (role RACER, body 0) that is not frozen, not
 *   immune, not yet caught by this field, whose end position lies within R
 *   (inclusive) or whose prev->pos segment touches the circle. Frozen from the
 *   NEXT step for exactly freeze ticks; then immune for escape ticks.
 * - Freeze (afterSteering: no propulsion, push or waypoint change BEFORE
 *   integration; afterContacts: bit-exact restore of the stored position and
 *   heading, then the unit's order is hidden from the single updateOrders
 *   pass with its clock shifted by one tick; afterOrders: order restored). A
 *   frozen Racer is a stationary soft neighbour for other Racers and is never
 *   displaced; against a growing Morph body it is immovable.
 * - Expiry (beforeTick of the last field step, after captures): the Blocker
 *   is marked dead (alive = 0) and stays a BLOCKER, so roles.blockers never
 *   decreases and the conversion cap is a lifetime budget (decision D8).
 */
import { FREEZE_FIELD } from '../../config/blockers-b1';
import { isClear, TEAM_COUNT } from '../arena';
import { queryRadius, rebuildGrid } from '../grid';
import { fnv1a, fnv1aU32, FNV_OFFSET_BASIS } from '../hash';
import { finishOrder } from '../orders';
import { blockerCap, blockerRadius, blockerSlotsLeft, keepOutRadius } from '../roles';
import type { StepExtension } from '../step';
import { isEligibleRacer, segmentTouchesCircle } from '../victory';
import {
  ORDER_HOLD,
  ORDER_NONE,
  OUTCOME_CANCELLED,
  ROLE_BLOCKER,
  ROLE_RACER,
  STATE_SWIMMING,
  type World,
} from '../world';

/** Ready / active Blocker: alive, stationary, non-solid (not swimming, not absorbed). */
export const STATE_STAGED = 3;

/** Deploy status per unit. */
export const DEPLOY_NONE = 0;
export const DEPLOY_ACTIVE = 1;
export const DEPLOY_SPENT = 2;

/** Target validation results (shared by the targeting preview and the rules). */
export const TARGET_OK = 0;
export const TARGET_NOT_FINITE = 1;
export const TARGET_OUTSIDE = 2;
export const TARGET_TISSUE = 3;
export const TARGET_EGG = 4;

/** Deploy command outcomes (recorded in the outcome ring by seq). */
export const DEPLOYED = 0;
export const DEPLOY_REJECT_NOT_READY = 1;
export const DEPLOY_REJECT_TEAM = 2;
export const DEPLOY_REJECT_TARGET = 3;
export const DEPLOY_REJECT_STALE = 4;

export interface DeployCommand {
  /** Tick at which the deploy is applied (the world.tick value before that step). */
  readonly tick: number;
  /** Ascending per match; deploys of one tick apply in seq order, after every core command. */
  readonly seq: number;
  readonly team: number;
  /** Source Ready Blocker (stable unit ID). */
  readonly id: number;
  readonly x: number;
  readonly y: number;
}

/** Tick counts of the field rules (from simulated seconds). */
export interface FieldTicks {
  readonly lifetime: number;
  readonly freeze: number;
  readonly escape: number;
}

export function fieldTicks(world: World): FieldTicks {
  const hz = world.config.sim.tickRate;
  return {
    lifetime: Math.round(FREEZE_FIELD.lifetimeSeconds * hz),
    freeze: Math.round(FREEZE_FIELD.freezeSeconds * hz),
    escape: Math.round(FREEZE_FIELD.escapeSeconds * hz),
  };
}

/** Minimum distance from the egg centre to a field centre (D3: keep-out 315 + radius 100 = 415). */
export function eggExclusion(world: World): number {
  return keepOutRadius(world) + FREEZE_FIELD.radius + FREEZE_FIELD.eggExtraClearance;
}

/**
 * Pure target check used by BOTH the targeting preview and the deploy rule,
 * so they always agree. The Blocker must sit in open water inside the map;
 * the field may extend through tissue (D4); a target is never moved.
 */
export function deployTargetReason(world: World, x: number, y: number): number {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return TARGET_NOT_FINITE;
  const r = blockerRadius(world);
  const a = world.arena;
  if (x < r || y < r || x > a.width - r || y > a.height - r) return TARGET_OUTSIDE;
  if (!isClear(a, x, y, r)) return TARGET_TISSUE;
  const dx = x - a.eggX;
  const dy = y - a.eggY;
  const min = eggExclusion(world);
  if (dx * dx + dy * dy < min * min) return TARGET_EGG;
  return TARGET_OK;
}

/** One field, copied out for rendering and the HUD (read-only view). */
export interface FieldView {
  active: boolean;
  unit: number;
  team: number;
  x: number;
  y: number;
  /** First step of the window (deploy tick). */
  start: number;
  /** First step after the window. */
  end: number;
  /** Captures made by this field. */
  captures: number;
}

/** Per-army accounting (Revision 2, correction C2). */
export interface ArmyAccounting {
  original: number;
  /** Alive swimming Racers (body 0), frozen included: the potential winners. */
  racers: number;
  frozen: number;
  moving: number;
  /** Units passing the victory eligibility rule right now. */
  eligible: number;
  transforming: number;
  ready: number;
  active: number;
  spent: number;
  /** Specialist cap (lifetime conversion budget). */
  cap: number;
  /** Conversions the simulation would still accept (before queued player claims). */
  slotsLeft: number;
}

export function emptyAccounting(): ArmyAccounting {
  return {
    original: 0,
    racers: 0,
    frozen: 0,
    moving: 0,
    eligible: 0,
    transforming: 0,
    ready: 0,
    active: 0,
    spent: 0,
    cap: 0,
    slotsLeft: 0,
  };
}

export interface FreezeFieldSystem extends StepExtension {
  /** Hands the deploy commands for the next step (consumed by afterCommands). */
  stage(commands: readonly DeployCommand[]): void;
  /** Clears all B.1 state (restart; the world itself is reset by resetMatch). */
  reset(): void;
  /** Rebinds to a new world (population change). */
  setWorld(world: World): void;
  readonly ticks: FieldTicks;
  /** Fields ever opened this match (slot count). */
  readonly fieldCount: number;
  readonly activeFields: number;
  /** Bumped whenever a deploy, capture, thaw-relevant or expiry change happens. */
  readonly version: number;
  fieldView(k: number, out: FieldView): FieldView;
  deployStatus(i: number): number;
  /** Field slot of a deployed Blocker, or -1. */
  fieldOf(i: number): number;
  /** Steps of freeze left for unit i as of world.tick (0 if not frozen). */
  frozenLeft(i: number, tick: number): number;
  /** True if unit i is immobilised in the step with index `tick`. */
  isFrozen(i: number, tick: number): boolean;
  /** Units of `team` captured at least once this match. */
  uniqueCaught(team: number): number;
  /** Outcome of the deploy (team, seq): DEPLOYED / DEPLOY_REJECT_*, or -1 if unknown. */
  deployOutcome(team: number, seq: number): number;
  /** Computed accounting for one army (between steps). */
  accounting(world: World, team: number, out: ArmyAccounting): ArmyAccounting;
}

/** FNV hash of every future-affecting B.1 array (determinism / replay). */
export function hashFreezeFields(sys: FreezeFieldSystem): number {
  return (sys as FreezeFieldImpl).hash();
}

const NO_DEPLOYS: readonly DeployCommand[] = [];

class FreezeFieldImpl implements FreezeFieldSystem {
  ticks: FieldTicks;
  private capacity = 0;
  private maxFields = 0;
  // Per unit.
  private frozenFrom = new Int32Array(0);
  private frozenUntil = new Int32Array(0);
  private escapeUntil = new Int32Array(0);
  private frozenWaypoint = new Uint8Array(0);
  private everCaught = new Uint8Array(0);
  private deployed = new Uint8Array(0);
  private slotOf = new Int32Array(0);
  private masked = new Uint8Array(0);
  private maskedOrder = new Uint8Array(0);
  private maskCount = 0;
  // Per field slot (never reused within a match).
  private fUnit = new Int32Array(0);
  private fTeam = new Uint8Array(0);
  private fX = new Float64Array(0);
  private fY = new Float64Array(0);
  private fStart = new Int32Array(0);
  private fActive = new Uint8Array(0);
  private fCount = new Int32Array(0);
  private caught = new Uint8Array(0);
  private used = 0;
  private active = 0;
  private caughtTeam = new Int32Array(TEAM_COUNT);
  /** Latest frozenUntil issued: no unit is frozen in steps >= this. */
  private freezeEnd = 0;
  private lastRoleVersion = -1;
  private query = new Int32Array(0);
  private pending: readonly DeployCommand[] = NO_DEPLOYS;
  // Outcome ring (feedback only; not read by the rules, not hashed).
  private outSeq = new Int32Array(FREEZE_FIELD.outcomeLogSize);
  private outTeam = new Int8Array(FREEZE_FIELD.outcomeLogSize);
  private outReason = new Int8Array(FREEZE_FIELD.outcomeLogSize);
  private outWritten = 0;
  version = 0;

  constructor(world: World) {
    this.ticks = fieldTicks(world);
    this.allocate(world);
  }

  private allocate(world: World): void {
    const n = world.capacity;
    const f = Math.max(1, TEAM_COUNT * blockerCap(world));
    if (n !== this.capacity) {
      this.capacity = n;
      this.frozenFrom = new Int32Array(n);
      this.frozenUntil = new Int32Array(n);
      this.escapeUntil = new Int32Array(n);
      this.frozenWaypoint = new Uint8Array(n);
      this.everCaught = new Uint8Array(n);
      this.deployed = new Uint8Array(n);
      this.slotOf = new Int32Array(n);
      this.masked = new Uint8Array(n);
      this.maskedOrder = new Uint8Array(n);
      this.query = new Int32Array(n);
    }
    if (f !== this.maxFields || this.caught.length !== f * n) {
      this.maxFields = f;
      this.fUnit = new Int32Array(f);
      this.fTeam = new Uint8Array(f);
      this.fX = new Float64Array(f);
      this.fY = new Float64Array(f);
      this.fStart = new Int32Array(f);
      this.fActive = new Uint8Array(f);
      this.fCount = new Int32Array(f);
      this.caught = new Uint8Array(f * n);
    }
    this.reset();
  }

  reset(): void {
    this.frozenFrom.fill(0);
    this.frozenUntil.fill(0);
    this.escapeUntil.fill(0);
    this.frozenWaypoint.fill(0);
    this.everCaught.fill(0);
    this.deployed.fill(DEPLOY_NONE);
    this.slotOf.fill(-1);
    this.masked.fill(0);
    this.maskedOrder.fill(0);
    this.maskCount = 0;
    this.fUnit.fill(-1);
    this.fTeam.fill(0);
    this.fX.fill(0);
    this.fY.fill(0);
    this.fStart.fill(0);
    this.fActive.fill(0);
    this.fCount.fill(0);
    this.caught.fill(0);
    this.used = 0;
    this.active = 0;
    this.caughtTeam.fill(0);
    this.freezeEnd = 0;
    this.lastRoleVersion = -1;
    this.pending = NO_DEPLOYS;
    this.outSeq.fill(0);
    this.outTeam.fill(-1);
    this.outReason.fill(0);
    this.outWritten = 0;
    this.version++;
  }

  setWorld(world: World): void {
    this.ticks = fieldTicks(world);
    this.allocate(world);
  }

  get fieldCount(): number {
    return this.used;
  }

  get activeFields(): number {
    return this.active;
  }

  stage(commands: readonly DeployCommand[]): void {
    this.pending = commands;
  }

  // ------------------------------------------------------------ hooks

  afterCommands(world: World): void {
    const cmds = this.pending;
    this.pending = NO_DEPLOYS;
    if (cmds.length === 0) return;
    // Ascending seq (stable), without allocating.
    let lastSeq = -Infinity;
    let lastIndex = -1;
    for (let done = 0; done < cmds.length; done++) {
      let pick = -1;
      for (let k = 0; k < cmds.length; k++) {
        const s = cmds[k].seq;
        if (s < lastSeq || (s === lastSeq && k <= lastIndex)) continue;
        if (pick < 0 || s < cmds[pick].seq) pick = k;
      }
      if (pick < 0) break;
      lastSeq = cmds[pick].seq;
      lastIndex = pick;
      this.record(cmds[pick], this.applyDeploy(world, cmds[pick]));
    }
  }

  private applyDeploy(world: World, cmd: DeployCommand): number {
    if (cmd.tick !== world.tick) return DEPLOY_REJECT_STALE;
    const i = cmd.id;
    if ((i | 0) !== i || i < 0 || i >= world.capacity) return DEPLOY_REJECT_NOT_READY;
    if (cmd.team < 0 || cmd.team >= TEAM_COUNT || world.team[i] !== cmd.team) {
      return DEPLOY_REJECT_TEAM;
    }
    if (
      world.alive[i] === 0 ||
      world.state[i] !== STATE_STAGED ||
      world.roles.role[i] !== ROLE_BLOCKER ||
      this.deployed[i] !== DEPLOY_NONE
    ) {
      return DEPLOY_REJECT_NOT_READY;
    }
    if (deployTargetReason(world, cmd.x, cmd.y) !== TARGET_OK) return DEPLOY_REJECT_TARGET;
    if (this.used >= this.maxFields) return DEPLOY_REJECT_NOT_READY;
    // Teleport: written before step() snapshots prev, so prev = pos (no swept path).
    world.posX[i] = cmd.x;
    world.posY[i] = cmd.y;
    world.prevX[i] = world.posX[i];
    world.prevY[i] = world.posY[i];
    world.speed[i] = 0;
    const k = this.used++;
    this.fUnit[k] = i;
    this.fTeam[k] = cmd.team;
    this.fX[k] = world.posX[i];
    this.fY[k] = world.posY[i];
    this.fStart[k] = world.tick;
    this.fActive[k] = 1;
    this.fCount[k] = 0;
    this.active++;
    this.deployed[i] = DEPLOY_ACTIVE;
    this.slotOf[i] = k;
    this.version++;
    return DEPLOYED;
  }

  private record(cmd: DeployCommand, reason: number): void {
    const size = this.outSeq.length;
    const slot = this.outWritten % size;
    this.outSeq[slot] = cmd.seq;
    this.outTeam[slot] = cmd.team;
    this.outReason[slot] = reason;
    this.outWritten++;
    this.version++;
  }

  afterSteering(world: World): void {
    const tick = world.tick;
    if (tick >= this.freezeEnd) return;
    const { frozenFrom, frozenUntil } = this;
    for (let i = 0; i < this.capacity; i++) {
      if (frozenUntil[i] <= tick || frozenFrom[i] > tick) continue;
      // No propulsion, push or turn before integration: integrate() then keeps
      // the unit exactly where it is (v = max(0, 0 - decel) = 0, no push).
      world.desX[i] = world.headX[i];
      world.desY[i] = world.headY[i];
      world.desSpeed[i] = 0;
      world.speed[i] = 0;
      world.pushX[i] = 0;
      world.pushY[i] = 0;
      // Waypoints advance by position; a parked unit must not skip ahead.
      world.waypoint[i] = this.frozenWaypoint[i];
    }
  }

  afterContacts(world: World): void {
    const tick = world.tick;
    if (tick >= this.freezeEnd) return;
    const { frozenFrom, frozenUntil } = this;
    const o = world.orders;
    for (let i = 0; i < this.capacity; i++) {
      if (frozenUntil[i] <= tick || frozenFrom[i] > tick) continue;
      // Bit-exact: cancels any contact push from a growing Morph body.
      world.posX[i] = world.prevX[i];
      world.posY[i] = world.prevY[i];
      world.headX[i] = world.prevHeadX[i];
      world.headY[i] = world.prevHeadY[i];
      world.speed[i] = 0;
      const ord = o.order[i];
      if (ord !== ORDER_NONE) {
        // Pause the order clock: hidden from this one updateOrders pass, and
        // its start shifted by the frozen tick so age = tick - orderTick + 1
        // is unchanged (no timeout, stuck window, settle or completion).
        this.masked[i] = 1;
        this.maskedOrder[i] = ord;
        this.maskCount++;
        o.order[i] = ORDER_NONE;
        o.orderTick[i]++;
        if (ord === ORDER_HOLD) o.holdUntil[i]++;
      }
    }
  }

  afterOrders(world: World): void {
    if (this.maskCount === 0) return;
    const o = world.orders;
    for (let i = 0; i < this.capacity; i++) {
      if (this.masked[i] === 0) continue;
      o.order[i] = this.maskedOrder[i];
      this.masked[i] = 0;
    }
    this.maskCount = 0;
  }

  beforeTick(world: World): void {
    const r = world.roles;
    // (i) Ready staging: a Morph completed this step (completion bumps roles.version).
    if (r.version !== this.lastRoleVersion) {
      for (let i = 0; i < this.capacity; i++) {
        if (
          world.alive[i] === 1 &&
          world.state[i] === STATE_SWIMMING &&
          r.role[i] === ROLE_BLOCKER &&
          r.morphing[i] === 0
        ) {
          if (world.orders.order[i] !== ORDER_NONE) finishOrder(world, i, OUTCOME_CANCELLED);
          world.state[i] = STATE_STAGED;
          world.speed[i] = 0;
          this.version++;
        }
      }
      this.lastRoleVersion = r.version;
    }
    if (this.active === 0) return;
    const tick = world.tick;
    const R = FREEZE_FIELD.radius;
    const R2 = R * R;
    // (ii) Captures. Fresh grid on END-of-step positions, so cell membership
    // and queryRadius's distance filter use the same positions; L is the
    // largest actual displacement this step of any candidate Racer (every
    // movement source included). A segment touching the circle has its end
    // within R + L of the centre, so the broad phase cannot miss it.
    rebuildGrid(world);
    let l2 = 0;
    for (let j = 0; j < this.capacity; j++) {
      if (!this.candidate(world, j)) continue;
      const dx = world.posX[j] - world.prevX[j];
      const dy = world.posY[j] - world.prevY[j];
      const d2 = dx * dx + dy * dy;
      if (d2 > l2) l2 = d2;
    }
    const reach = R + Math.sqrt(l2) + 1e-6;
    const { freeze, escape, lifetime } = this.ticks;
    for (let k = 0; k < this.used; k++) {
      if (this.fActive[k] === 0) continue;
      const cx = this.fX[k];
      const cy = this.fY[k];
      const team = this.fTeam[k];
      const base = k * this.capacity;
      const n = queryRadius(world, cx, cy, reach, this.query);
      for (let q = 0; q < n; q++) {
        const j = this.query[q];
        if (world.team[j] === team || !this.candidate(world, j)) continue;
        if (this.caught[base + j] === 1) continue;
        if (this.frozenUntil[j] > tick) continue;
        if (tick < this.escapeUntil[j]) continue;
        const dx = world.posX[j] - cx;
        const dy = world.posY[j] - cy;
        const inside =
          dx * dx + dy * dy <= R2 ||
          segmentTouchesCircle(
            world.prevX[j],
            world.prevY[j],
            world.posX[j],
            world.posY[j],
            cx,
            cy,
            R,
          );
        if (!inside) continue;
        this.caught[base + j] = 1;
        this.fCount[k]++;
        this.frozenFrom[j] = tick + 1;
        this.frozenUntil[j] = tick + 1 + freeze;
        this.escapeUntil[j] = tick + 1 + freeze + escape;
        this.frozenWaypoint[j] = world.waypoint[j];
        world.speed[j] = 0;
        if (this.frozenUntil[j] > this.freezeEnd) this.freezeEnd = this.frozenUntil[j];
        if (this.everCaught[j] === 0) {
          this.everCaught[j] = 1;
          this.caughtTeam[world.team[j]]++;
        }
        this.version++;
      }
    }
    // (iii) Expiry after the last step of the window (the Blocker dies; no refund).
    for (let k = 0; k < this.used; k++) {
      if (this.fActive[k] === 0 || this.fStart[k] + lifetime - 1 !== tick) continue;
      const i = this.fUnit[k];
      this.fActive[k] = 0;
      this.active--;
      world.alive[i] = 0;
      this.deployed[i] = DEPLOY_SPENT;
      this.version++;
    }
  }

  /** An alive swimming Racer (not morphing, not a body): the only units a field can freeze. */
  private candidate(world: World, j: number): boolean {
    return (
      world.alive[j] === 1 &&
      world.state[j] === STATE_SWIMMING &&
      world.roles.role[j] === ROLE_RACER &&
      world.roles.body[j] === 0
    );
  }

  // ------------------------------------------------------------ views

  fieldView(k: number, out: FieldView): FieldView {
    out.active = this.fActive[k] === 1;
    out.unit = this.fUnit[k];
    out.team = this.fTeam[k];
    out.x = this.fX[k];
    out.y = this.fY[k];
    out.start = this.fStart[k];
    out.end = this.fStart[k] + this.ticks.lifetime;
    out.captures = this.fCount[k];
    return out;
  }

  deployStatus(i: number): number {
    return this.deployed[i];
  }

  fieldOf(i: number): number {
    return this.slotOf[i];
  }

  isFrozen(i: number, tick: number): boolean {
    return this.frozenFrom[i] <= tick && tick < this.frozenUntil[i];
  }

  frozenLeft(i: number, tick: number): number {
    if (this.frozenUntil[i] <= tick) return 0;
    return this.frozenUntil[i] - Math.max(tick, this.frozenFrom[i]);
  }

  uniqueCaught(team: number): number {
    return this.caughtTeam[team];
  }

  deployOutcome(team: number, seq: number): number {
    const size = this.outSeq.length;
    const held = Math.min(this.outWritten, size);
    for (let k = 1; k <= held; k++) {
      const slot = (this.outWritten - k) % size;
      if (this.outSeq[slot] === seq && this.outTeam[slot] === team) return this.outReason[slot];
    }
    return -1;
  }

  accounting(world: World, team: number, out: ArmyAccounting): ArmyAccounting {
    const a = emptyAccounting();
    a.original = world.perTeam;
    const tick = world.tick;
    const r = world.roles;
    for (let i = 0; i < world.capacity; i++) {
      if (world.team[i] !== team) continue;
      if (world.alive[i] === 0) {
        if (r.role[i] === ROLE_BLOCKER) a.spent++;
        continue;
      }
      if (world.state[i] === STATE_STAGED) {
        if (this.deployed[i] === DEPLOY_ACTIVE) a.active++;
        else a.ready++;
        continue;
      }
      if (world.state[i] !== STATE_SWIMMING) continue;
      if (r.morphing[i] === 1) {
        a.transforming++;
        continue;
      }
      if (r.role[i] === ROLE_RACER && r.body[i] === 0) {
        a.racers++;
        if (this.isFrozen(i, tick)) a.frozen++;
        if (isEligibleRacer(world, i)) a.eligible++;
      }
    }
    a.moving = a.racers - a.frozen;
    a.cap = blockerCap(world);
    a.slotsLeft = blockerSlotsLeft(world, team);
    Object.assign(out, a);
    return out;
  }

  hash(): number {
    let h = fnv1aU32(this.used, FNV_OFFSET_BASIS);
    h = fnv1aU32(this.active, h);
    h = fnv1aU32(this.freezeEnd, h);
    for (const arr of [
      this.frozenFrom,
      this.frozenUntil,
      this.escapeUntil,
      this.frozenWaypoint,
      this.everCaught,
      this.deployed,
      this.slotOf,
      this.fUnit,
      this.fTeam,
      this.fX,
      this.fY,
      this.fStart,
      this.fActive,
      this.fCount,
      this.caught,
      this.caughtTeam,
    ]) {
      h = fnv1a(arr, h);
    }
    return h;
  }
}

export function createFreezeFieldSystem(world: World): FreezeFieldSystem {
  return new FreezeFieldImpl(world);
}
