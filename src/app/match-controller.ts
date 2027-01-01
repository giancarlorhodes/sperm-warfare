/**
 * Player-match input pipeline (app layer, no DOM): screen coordinates ->
 * shared camera transform -> selection -> command queue -> step().
 *
 * The browser pointer and keyboard handlers call exactly these methods, and so
 * do the gameplay tests, so automated tests exercise the production pipeline
 * rather than writing simulation state directly.
 */
import { INPUT } from '../config/input';
import {
  blockerSlotsLeft,
  CMD_HOLD,
  CMD_MORPH,
  CMD_MOVE,
  CMD_RESUME,
  destinationClearance,
  findCommandOutcome,
  inKeepOut,
  morphKeepOutOk,
  ORDER_HOLD,
  PROJECT_ADJUSTED,
  PROJECT_INVALID,
  projectDestination,
  rankMorphCandidates,
  REJECT_ALREADY,
  REJECT_CAPACITY,
  REJECT_COOLDOWN,
  REJECT_COUNT,
  REJECT_KEEPOUT,
  RESULT_NONE,
  ROLE_RACER,
  STATE_SWIMMING,
  TEAM_BLUE,
  type Command,
  type World,
} from '../sim';
import { CommandLog } from '../loop/recorder';
import type { Camera } from '../render/camera';
import { CommandQueue } from '../input/command-queue';
import { pickTolerancePx, pickUnit, Selection } from '../input/selection';

export interface MoveFeedback {
  /** none: nothing selected or orders not accepted; invalid: no usable destination. */
  readonly status: 'none' | 'ok' | 'adjusted' | 'invalid';
  /** Where the units will go (projected into open water), world units. */
  readonly x: number;
  readonly y: number;
  readonly command: Command | null;
}

/**
 * Feedback for B (Morph) and H (Hold).
 *
 * Queued (returned at once by morph()/hold(), even while paused): a prediction
 * with the simulation's own rules from the world the player sees PLUS every
 * command still pending for the next tick, replayed in seq order. Units and
 * cap slots claimed by a pending command are never promised again (a second
 * B while paused queues 0 more: `already`), and a pending Move/Resume after a
 * pending Hold predicts its cooldown.
 *
 * Confirmed (confirmed(command), after the step): the simulation's own
 * per-command record. Only that one is authoritative.
 */
export interface RoleFeedback {
  /** queued: predicted; confirmed: the simulation's record. */
  readonly status: 'queued' | 'confirmed';
  readonly command: Command | null;
  /** Selected own units considered. */
  readonly requested: number;
  /** Units expected to convert / start holding. */
  readonly accepted: number;
  /** Morph: not converted because the specialist cap is reached. */
  readonly capacity: number;
  /** Already Blockers / morphing / claimed by a pending Morph (Morph), or already holding / claimed by a pending Hold (Hold). */
  readonly already: number;
  /** Inside the egg keep-out ring. */
  readonly keepOut: number;
  /** Hold: still cooling down. */
  readonly cooldown: number;
}

const NO_ROLE_FEEDBACK: RoleFeedback = {
  status: 'queued',
  command: null,
  requested: 0,
  accepted: 0,
  capacity: 0,
  already: 0,
  keepOut: 0,
  cooldown: 0,
};

const projected = new Float64Array(2);

/**
 * Predicted effects of pending commands, per unit (bit flags). Exported for
 * read-only consumers of pendingClaims().
 */
export const CLAIM_MORPH = 1;
export const CLAIM_HOLD = 2;
export const CLAIM_COOLDOWN = 4;

export class MatchController {
  selection: Selection;
  readonly log = new CommandLog(INPUT.maxLoggedCommands);
  readonly queue: CommandQueue;
  /** Interpolation alpha of the last rendered frame (what the player sees). */
  alpha = 1;
  /**
   * Render-only sprite scale of the current preset (RENDER.presetDisplayScale);
   * widens the click tolerance with the drawn head. 1 = the reference size.
   */
  displayScale = 1;
  /** Per-unit claims of pending role commands (preallocated; rebuilt per prediction). */
  private claims: Uint8Array;
  /**
   * App-owned ranking scratch for Morph prediction (FC-R): prediction never
   * touches simulation-owned arrays such as world.roles.rankIds/rankKey.
   */
  private predIds: Int32Array;
  private predKeys: Float64Array;
  /**
   * Commands issued by this controller for the CURRENT match and world. A new
   * set on reset()/setWorld(), so a command from an earlier match (whose seq
   * numbers restart at 1) can never be confirmed with another match's record.
   */
  private issued = new WeakSet<Command>();

  constructor(
    public world: World,
    readonly camera: Camera,
    readonly team: number = TEAM_BLUE,
  ) {
    this.selection = new Selection(world.capacity);
    this.queue = new CommandQueue(team, this.log);
    this.claims = new Uint8Array(world.capacity);
    this.predIds = new Int32Array(world.perTeam);
    this.predKeys = new Float64Array(world.perTeam);
  }

  /** The world was rebuilt (population change). */
  setWorld(world: World): void {
    this.world = world;
    this.selection = new Selection(world.capacity);
    this.claims = new Uint8Array(world.capacity);
    this.predIds = new Int32Array(world.perTeam);
    this.predKeys = new Float64Array(world.perTeam);
    this.reset();
  }

  /** Orders are accepted only in a player match that is still undecided. */
  get accepting(): boolean {
    return this.world.config.rules.commands && this.world.match.result === RESULT_NONE;
  }

  /** Clears selection, pending commands, sequence counter and the log (restart). */
  reset(): void {
    this.selection.clear();
    this.queue.clear();
    this.log.clear();
    this.claims.fill(0);
    this.issued = new WeakSet<Command>();
    this.alpha = 1;
  }

  private worldX(sx: number): number {
    return this.camera.screenToWorldX(sx);
  }

  private worldY(sy: number): number {
    return this.camera.screenToWorldY(sy);
  }

  /** Left click at screen (sx, sy). */
  click(sx: number, sy: number, shift: boolean): void {
    if (!this.accepting) return;
    const maxDist =
      pickTolerancePx(this.camera.scale, this.world.config.racer, this.displayScale) /
      this.camera.scale;
    const id = pickUnit(
      this.world,
      this.team,
      this.alpha,
      this.worldX(sx),
      this.worldY(sy),
      maxDist,
    );
    if (id < 0) {
      if (!shift) this.selection.clear();
      return;
    }
    if (shift) this.selection.toggle(id);
    else {
      this.selection.clear();
      this.selection.add(id);
    }
  }

  /** Drag box between two screen points. Shift adds to the selection. */
  box(sx0: number, sy0: number, sx1: number, sy1: number, shift: boolean): void {
    if (!this.accepting) return;
    if (!shift) this.selection.clear();
    this.selection.addBox(
      this.world,
      this.team,
      this.alpha,
      this.worldX(sx0),
      this.worldY(sy0),
      this.worldX(sx1),
      this.worldY(sy1),
    );
  }

  /** Live drag-box preview: the selection count a release at these screen corners would give. */
  previewBox(sx0: number, sy0: number, sx1: number, sy1: number, shift: boolean): number {
    if (!this.accepting) return 0;
    return this.selection.countAfterBox(
      this.world,
      this.team,
      this.alpha,
      this.worldX(sx0),
      this.worldY(sy0),
      this.worldX(sx1),
      this.worldY(sy1),
      shift,
    );
  }

  selectAll(): void {
    if (this.accepting) this.selection.addAll(this.world, this.team);
  }

  clearSelection(): void {
    this.selection.clear();
  }

  /** Right click: Move the selection to screen (sx, sy). */
  move(sx: number, sy: number): MoveFeedback {
    const wx = this.worldX(sx);
    const wy = this.worldY(sy);
    if (!this.accepting || this.selection.count === 0) {
      return { status: 'none', x: wx, y: wy, command: null };
    }
    const p = projectDestination(
      this.world.arena,
      destinationClearance(this.world),
      wx,
      wy,
      projected,
    );
    if (p === PROJECT_INVALID) return { status: 'invalid', x: wx, y: wy, command: null };
    const command = this.queue.issueMove(this.world.tick, this.selection.snapshot(), wx, wy);
    return {
      status: p === PROJECT_ADJUSTED ? 'adjusted' : 'ok',
      x: projected[0],
      y: projected[1],
      command,
    };
  }

  /** A key: the selection resumes autonomous behaviour. */
  resume(): Command | null {
    if (!this.accepting || this.selection.count === 0) return null;
    return this.queue.issueResume(this.world.tick, this.selection.snapshot());
  }

  /** B key: convert the selected Racers to Blockers (partial acceptance up to the cap). */
  morph(): RoleFeedback {
    return this.roleCommand(CMD_MORPH);
  }

  /** H key: the selection holds its current positions. */
  hold(): RoleFeedback {
    return this.roleCommand(CMD_HOLD);
  }

  /**
   * The simulation's record of an applied Morph/Hold command, or null while it
   * is still queued, if it was not a role command, or if its record has been
   * evicted from the outcome ring (never another command's result).
   */
  confirmed(command: Command | null): RoleFeedback | null {
    if (command === null || !this.issued.has(command)) return null;
    const r = this.world.roles;
    const slot = findCommandOutcome(this.world, command.team, command.seq);
    if (slot < 0 || r.cmdKind[slot] !== command.kind) return null;
    const rej = slot * REJECT_COUNT;
    return {
      status: 'confirmed',
      command,
      requested: r.cmdRequested[slot],
      accepted: r.cmdAccepted[slot],
      capacity: r.cmdRejected[rej + REJECT_CAPACITY],
      already: r.cmdRejected[rej + REJECT_ALREADY],
      keepOut: r.cmdRejected[rej + REJECT_KEEPOUT],
      cooldown: r.cmdRejected[rej + REJECT_COOLDOWN],
    };
  }

  /**
   * Predicts a Morph/Hold for `ids` against the world plus the current claims;
   * with commit, records the claims it makes. Counts go into this.counts.
   * Returns the slots it uses (Morph).
   */
  private predict(kind: number, ids: Int32Array, slots: number, commit: boolean): number {
    const w = this.world;
    const r = w.roles;
    const c = this.claims;
    const n = this.counts;
    n.fill(0);
    let eligible = 0;
    const pid = this.predIds;
    const pkey = this.predKeys;
    const { eggX, eggY } = w.arena;
    for (let k = 0; k < ids.length; k++) {
      const i = ids[k];
      if (w.team[i] !== this.team || w.alive[i] === 0 || w.state[i] !== STATE_SWIMMING) continue;
      n[0]++;
      if (kind === CMD_MORPH) {
        if (r.role[i] !== ROLE_RACER || r.morphing[i] === 1 || (c[i] & CLAIM_MORPH) !== 0) n[2]++;
        else if (!morphKeepOutOk(w, w.posX[i], w.posY[i])) n[3]++;
        else {
          // Same key as the simulation's applyMorph (distance from the egg).
          const dx = w.posX[i] - eggX;
          const dy = w.posY[i] - eggY;
          pid[eligible] = i;
          pkey[eligible] = dx * dx + dy * dy;
          eligible++;
        }
      } else {
        const holding =
          (w.orders.order[i] === ORDER_HOLD && (c[i] & CLAIM_COOLDOWN) === 0) ||
          (c[i] & CLAIM_HOLD) !== 0;
        const body = r.body[i] === 1 || (c[i] & CLAIM_MORPH) !== 0;
        if (holding) n[2]++;
        else if (w.tick < w.orders.holdCooldownUntil[i] || (c[i] & CLAIM_COOLDOWN) !== 0) n[4]++;
        else if (body && inKeepOut(w, w.posX[i], w.posY[i], r.radius[i])) n[3]++;
        else {
          eligible++;
          if (commit) c[i] |= CLAIM_HOLD;
        }
      }
    }
    if (kind !== CMD_MORPH) {
      n[1] = eligible;
      return 0;
    }
    // Exact reservations: the simulation's own ranking (shared code, app-owned
    // buffers) decides WHICH units take the remaining slots; only those are
    // claimed, so a later prediction reports the rest as over capacity.
    const take = rankMorphCandidates(w, pid, pkey, eligible, slots);
    if (commit) for (let k = 0; k < take; k++) c[pid[k]] |= CLAIM_MORPH;
    n[1] = take;
    n[5] = eligible - take;
    return take;
  }

  /** Scratch counts of the last prediction: requested, accepted, already, keepOut, cooldown, capacity. */
  private readonly counts = new Int32Array(6);

  /** A pending Move/Resume cancels any (pending or current) Hold of its units: cooldown. */
  private claimCancel(ids: Int32Array): void {
    const w = this.world;
    const c = this.claims;
    for (let k = 0; k < ids.length; k++) {
      const i = ids[k];
      if (i < 0 || i >= c.length) continue;
      if ((c[i] & CLAIM_HOLD) !== 0 || w.orders.order[i] === ORDER_HOLD) {
        c[i] = (c[i] & ~CLAIM_HOLD) | CLAIM_COOLDOWN;
      }
    }
  }

  /**
   * Replays the pending commands for the next tick (seq order) into the claim
   * mask, from scratch. Returns the specialist slots left after the pending
   * Morph reservations.
   */
  private replayPending(): number {
    const w = this.world;
    this.claims.fill(0);
    let slots = blockerSlotsLeft(w, this.team);
    const pending = this.queue.pending;
    for (let p = 0; p < pending.length; p++) {
      const cmd = pending[p];
      if (cmd.tick !== w.tick) continue;
      if (cmd.kind === CMD_MORPH || cmd.kind === CMD_HOLD) {
        slots -= this.predict(cmd.kind, cmd.ids, slots, true);
      } else if (cmd.kind === CMD_MOVE || cmd.kind === CMD_RESUME) this.claimCancel(cmd.ids);
    }
    return slots;
  }

  /**
   * Read-only, queue-aware view of the pending commands: a FRESH replay of the
   * current queue, copied into the caller's buffer (CLAIM_* bits per unit;
   * length >= world.capacity). Returns the specialist slots left after pending
   * Morph reservations. The controller's own scratch is never exposed.
   */
  pendingClaims(out: Uint8Array): number {
    const slots = this.replayPending();
    out.set(this.claims.subarray(0, Math.min(out.length, this.claims.length)));
    return slots;
  }

  /**
   * Issues a Morph/Hold for exactly `ids` (not the selection), with the same
   * prediction, queue and confirmation path as morph()/hold(). For callers
   * that filter the selection first (the player Hold filter); the selection
   * itself is left unchanged.
   */
  issueRoleIds(kind: typeof CMD_MORPH | typeof CMD_HOLD, ids: Int32Array): RoleFeedback {
    if (!this.accepting || ids.length === 0) return NO_ROLE_FEEDBACK;
    return this.roleCommandFor(kind, ids);
  }

  private roleCommand(kind: typeof CMD_MORPH | typeof CMD_HOLD): RoleFeedback {
    if (!this.accepting || this.selection.count === 0) return NO_ROLE_FEEDBACK;
    return this.roleCommandFor(kind, this.selection.snapshot());
  }

  private roleCommandFor(kind: typeof CMD_MORPH | typeof CMD_HOLD, ids: Int32Array): RoleFeedback {
    const w = this.world;
    const slots = this.replayPending();
    this.predict(kind, ids, slots, false);
    const n = this.counts;
    const command =
      kind === CMD_MORPH ? this.queue.issueMorph(w.tick, ids) : this.queue.issueHold(w.tick, ids);
    if (command !== null) this.issued.add(command);
    return {
      status: 'queued',
      command,
      requested: n[0],
      accepted: n[1],
      capacity: n[5],
      already: n[2],
      keepOut: n[3],
      cooldown: n[4],
    };
  }

  /** Commands for the step about to run (recorded in the log). */
  commandsForStep(): readonly Command[] {
    return this.queue.take(this.world.tick);
  }
}
