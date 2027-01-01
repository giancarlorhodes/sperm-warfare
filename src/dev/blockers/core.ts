/**
 * Blockers prototype core (no DOM, no Pixi; unit-tested).
 *
 * The ONE action path: keys (B / H) and panel buttons both call run(); the
 * A key and the Resume button both go through the app's existing
 * 'resumeAutonomy' action, which reports back via noteResume().
 *
 * - morph(): the existing MatchController.morph() (full selection; the
 *   simulation does the cap, remaining-Racer rule, ranking and partial
 *   acceptance). The UI only refuses an empty or Racer-free selection.
 * - hold(): a FRESH queue-aware claim copy (pendingClaims) -> the player
 *   filter (completed own Blockers only) -> issueRoleIds(CMD_HOLD, ids). With
 *   no eligible unit no command is issued. The selection is never changed.
 *   MatchController.hold() (the internal whole-selection Hold) is never used.
 *
 * view() builds the panel model from world state (read-only).
 */
import {
  blockerCap,
  CMD_HOLD,
  CMD_MOVE,
  ORDER_HOLD,
  RESULT_NONE,
  ROLE_BLOCKER,
  ROLE_RACER,
  STATE_SWIMMING,
  type Command,
  type World,
} from '../../sim';
import {
  CLAIM_COOLDOWN,
  CLAIM_HOLD,
  CLAIM_MORPH,
  type MatchController,
} from '../../app/match-controller';
import { OrderTracker } from './order-tracker';
import { filterPlayerHold, type HoldFilter } from './player-hold';
import {
  holdIssuedText,
  holdNothingText,
  holdRecordText,
  morphIssuedText,
  morphRecordText,
  moveText,
  resumeText,
  secondsText,
  TEXT,
} from './wording';

export type PrototypeAction = 'morph' | 'hold';

export interface ActionResult {
  readonly text: string;
  readonly command: Command | null;
}

export interface PanelView {
  selected: number;
  racers: number;
  transforming: number;
  blockers: number;
  holding: number;
  canHold: number;
  recharging: number;
  /** Soonest cooldown end among selected recharging Blockers (s text), or ''. */
  rechargeText: string;
  room: number;
  cap: number;
  armyBlockers: number;
  armyTransforming: number;
  armyHolding: number;
  /** Morph / Hold buttons usable now (else the title says why). */
  morphEnabled: boolean;
  morphReason: string;
  holdEnabled: boolean;
  holdReason: string;
  resumeEnabled: boolean;
  message: string;
  lastOrder: string;
  otherOrder: string;
  next: string;
  frozen: boolean;
}

export interface CoreDeps {
  readonly controller: MatchController;
  /** True while the match clock is stopped (briefing or pause). */
  paused(): boolean;
  /** True at the paused briefing (tick 0, before the first start). */
  briefing(): boolean;
}

export class PrototypeCore {
  readonly tracker: OrderTracker;
  private claims: Uint8Array;
  private world: World;
  private message = '';
  /** Last Move command noted (so each new Move is reported once). */
  private lastMove: Command | null = null;
  /** Incremented when the message changes. */
  messageVersion = 0;
  /** Hold commands issued / IDs in them / IDs that were NOT completed Blockers at issue (must stay 0). */
  readonly holdAudit = { commands: 0, ids: 0, violations: 0 };

  constructor(private readonly deps: CoreDeps) {
    this.world = deps.controller.world;
    this.claims = new Uint8Array(this.world.capacity);
    this.tracker = new OrderTracker(this.world, deps.controller);
  }

  private get controller(): MatchController {
    return this.deps.controller;
  }

  private get tickRate(): number {
    return this.world.config.sim.tickRate;
  }

  /** The controller's world was replaced (population change). */
  setWorld(world: World): void {
    this.world = world;
    this.claims = new Uint8Array(world.capacity);
    this.tracker.setWorld(world);
    this.lastMove = null;
    this.say('');
  }

  /** Restart: forget orders and messages (pending commands were cleared by the controller). */
  reset(): void {
    this.tracker.reset();
    this.lastMove = null;
    this.say('');
  }

  private say(text: string): void {
    if (text !== this.message) {
      this.message = text;
      this.messageVersion++;
    }
  }

  get lastMessage(): string {
    return this.message;
  }

  run(action: PrototypeAction): ActionResult {
    const res = action === 'morph' ? this.morph() : this.hold();
    this.say(res.text);
    return res;
  }

  private closed(): ActionResult | null {
    if (!this.controller.accepting || this.tracker.isFrozen) {
      return { text: TEXT.matchOver, command: null };
    }
    if (this.controller.selection.count === 0) return { text: TEXT.noSelection, command: null };
    return null;
  }

  private morph(): ActionResult {
    const closed = this.closed();
    if (closed) return closed;
    const c = this.controller;
    const w = this.world;
    const ids = c.selection.snapshot();
    let racers = 0;
    for (let k = 0; k < ids.length; k++) {
      const i = ids[k];
      if (
        w.team[i] === c.team &&
        w.alive[i] === 1 &&
        w.state[i] === STATE_SWIMMING &&
        w.roles.role[i] === ROLE_RACER &&
        w.roles.morphing[i] === 0
      ) {
        racers++;
      }
    }
    if (racers === 0) return { text: TEXT.noRacers, command: null };
    const room = c.pendingClaims(this.claims);
    const fb = c.morph();
    if (fb.command) this.tracker.noteMorph(fb.command, fb);
    return { text: morphIssuedText(racers, room, this.deps.paused()), command: fb.command };
  }

  private hold(): ActionResult {
    const closed = this.closed();
    if (closed) return closed;
    const c = this.controller;
    const w = this.world;
    const hs = w.config.roles.hold.seconds;
    c.pendingClaims(this.claims);
    const f = filterPlayerHold(w, c.selection.snapshot(), c.team, this.claims);
    if (f.ids.length === 0) {
      return {
        text: holdNothingText(f, this.tickRate, w.config.roles.hold.cooldownSeconds),
        command: null,
      };
    }
    const fb = c.issueRoleIds(CMD_HOLD, f.ids);
    if (fb.command) {
      this.tracker.noteHold(fb.command, fb, f);
      this.audit(fb.command);
    }
    return {
      text: holdIssuedText(f.ids.length, f, this.deps.paused(), hs, this.tickRate),
      command: fb.command,
    };
  }

  /** Independent re-check of an issued player Hold (HD-2 contract). */
  private audit(cmd: Command): void {
    const w = this.world;
    const r = w.roles;
    this.holdAudit.commands++;
    for (let k = 0; k < cmd.ids.length; k++) {
      const i = cmd.ids[k];
      this.holdAudit.ids++;
      const ok =
        w.team[i] === this.controller.team &&
        w.alive[i] === 1 &&
        w.state[i] === STATE_SWIMMING &&
        r.role[i] === ROLE_BLOCKER &&
        r.morphing[i] === 0 &&
        r.body[i] === 1;
      if (!ok) this.holdAudit.violations++;
    }
    if (this.holdAudit.violations > 0) {
      console.error(
        'Blockers prototype: a Hold was issued to a unit that is not a completed Blocker.',
      );
    }
  }

  /** The app issued a Resume (A key or the Resume button). */
  noteResume(command: Command | null): void {
    if (command === null) {
      if (this.controller.selection.count === 0) this.say(TEXT.noSelection);
      return;
    }
    this.say(resumeText(command.ids.length, this.deps.paused()));
  }

  /** Called after pointer input: reports a new Move command once. */
  noteQueue(): void {
    const pending = this.controller.queue.pending;
    const last = pending.length ? pending[pending.length - 1] : null;
    if (last === null || last.kind !== CMD_MOVE || last === this.lastMove) return;
    this.lastMove = last;
    // Holding (or queued-to-hold) Blockers in the Move will be released.
    const w = this.world;
    this.controller.pendingClaims(this.claims);
    let holding = 0;
    for (let k = 0; k < last.ids.length; k++) {
      const i = last.ids[k];
      if (w.orders.order[i] === ORDER_HOLD || (this.claims[i] & CLAIM_COOLDOWN) !== 0) holding++;
    }
    this.say(
      moveText(last.ids.length, holding, this.deps.paused(), w.config.roles.hold.cooldownSeconds),
    );
  }

  /** After every step(world, applied); freezes once the match is decided. */
  afterStep(applied: readonly Command[]): void {
    this.tracker.afterStep(applied);
    if (this.world.match.result !== RESULT_NONE) this.tracker.freeze();
  }

  /** Read-only panel model. O(selection + capacity) without allocation beyond the snapshot. */
  view(): PanelView {
    const w = this.world;
    const c = this.controller;
    const r = w.roles;
    const o = w.orders;
    const team = c.team;
    const tick = w.tick;
    const room = c.pendingClaims(this.claims);
    const ids = c.selection.snapshot();
    let racers = 0;
    let transforming = 0;
    let blockers = 0;
    let holding = 0;
    let recharging = 0;
    let soonest = -1;
    for (let k = 0; k < ids.length; k++) {
      const i = ids[k];
      if (w.team[i] !== team || w.alive[i] === 0 || w.state[i] !== STATE_SWIMMING) continue;
      if (r.morphing[i] === 1 || (this.claims[i] & CLAIM_MORPH) !== 0) transforming++;
      else if (r.role[i] === ROLE_BLOCKER) {
        blockers++;
        if (o.order[i] === ORDER_HOLD || (this.claims[i] & CLAIM_HOLD) !== 0) holding++;
        else if (tick < o.holdCooldownUntil[i]) {
          recharging++;
          const left = o.holdCooldownUntil[i] - tick;
          if (soonest < 0 || left < soonest) soonest = left;
        }
      } else racers++;
    }
    const f: HoldFilter = filterPlayerHold(w, ids, team, this.claims);
    const frozen = this.tracker.isFrozen || w.match.result !== RESULT_NONE;
    const accepting = c.accepting && !frozen;
    const paused = this.deps.paused();
    const sel = ids.length;
    const morphEnabled = accepting && racers > 0;
    const morphReason = !accepting
      ? TEXT.matchOver
      : sel === 0
        ? TEXT.noSelection
        : racers === 0
          ? TEXT.noRacers
          : 'Turn the selected Racers into Blockers (B)';
    const holdEnabled = accepting && f.ids.length > 0;
    const holdReason = !accepting
      ? TEXT.matchOver
      : sel === 0
        ? TEXT.noSelection
        : f.ids.length === 0
          ? 'No finished, ready Blockers selected'
          : `Hold ${f.ids.length} finished Blockers in place (H)`;
    const cfg = w.config.roles;
    const lm = this.tracker.lastMorph;
    const lh = this.tracker.lastHold;
    const mText = lm
      ? morphRecordText(lm, paused, cfg.blocker.capFraction, cfg.blocker.minRacers)
      : '';
    const hText = lh ? holdRecordText(lh, paused, tick, this.tickRate) : '';
    const morphFirst = lm !== null && (lh === null || lm.command.seq > lh.command.seq);
    const lastOrder = morphFirst ? mText : hText;
    const otherActive = morphFirst
      ? lh !== null && (lh.phase === 'queued' || lh.holdingNow > 0)
      : lm !== null && (lm.phase === 'queued' || lm.pending > 0);
    const otherOrder = otherActive ? (morphFirst ? hText : mText) : '';
    return {
      selected: sel,
      racers,
      transforming,
      blockers,
      holding,
      canHold: f.ids.length,
      recharging,
      rechargeText: soonest > 0 ? secondsText(soonest, this.tickRate) : '',
      room,
      cap: blockerCap(w),
      armyBlockers: r.blockers[team],
      armyTransforming: r.morphingCount[team],
      armyHolding: o.holding[team],
      morphEnabled,
      morphReason,
      holdEnabled,
      holdReason,
      resumeEnabled: accepting && sel > 0,
      message: frozen ? TEXT.frozen : this.message,
      lastOrder,
      otherOrder,
      next: this.nextHint(frozen, sel, racers, transforming, f, room, holding, paused),
      frozen,
    };
  }

  private nextHint(
    frozen: boolean,
    sel: number,
    racers: number,
    transforming: number,
    f: HoldFilter,
    room: number,
    holding: number,
    paused: boolean,
  ): string {
    if (frozen) return 'Press R to play again.';
    if (sel === 0) {
      return this.deps.briefing()
        ? 'Drag a box around some cyan Racers to select them.'
        : 'Select swimmers (click or drag).';
    }
    if (f.ids.length > 0) return `Press H to Hold ${f.ids.length} finished Blockers in place.`;
    if (transforming > 0 || f.morphQueued > 0) {
      return paused
        ? 'Press Space: the Morph starts when the match runs.'
        : 'Wait for the solid disc (about 1 s), then press H.';
    }
    if (holding > 0) return 'Right-click to reposition (ends the Hold); A to release.';
    if (racers > 0 && room > 0) {
      return 'Press B to turn the selected Racers into Blockers (each one costs a Racer).';
    }
    if (racers > 0) return 'No Blocker room left: these Racers race. Right-click to move them.';
    return 'Right-click to reposition; A to release.';
  }
}
