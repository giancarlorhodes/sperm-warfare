/**
 * B.1 prototype logic (development only; no DOM, no PixiJS, unit-tested).
 *
 * The only player path into the B.1 rules: Morph goes through the production
 * MatchController (CMD_MORPH, unchanged); deploys go through DeployQueue into
 * the opt-in simulation extension. Reads world state; never writes it (the
 * extension, inside step(), is the only writer). Targeting modes: see
 * targeting.ts (Revision 2, C3).
 */
import { B1_VISUALS, FREEZE_FIELD } from '../../../config/blockers-b1';
import type { MatchController } from '../../../app/match-controller';
import { RESULT_NONE, ROLE_RACER, STATE_SWIMMING, type Command, type World } from '../../../sim';
import {
  createFreezeFieldSystem,
  deployTargetReason,
  DEPLOY_NONE,
  eggExclusion,
  emptyAccounting,
  STATE_STAGED,
  TARGET_OK,
  type ArmyAccounting,
  type DeployCommand,
  type FreezeFieldSystem,
} from '../../../sim/ext/freeze-field';
import { OrderTracker } from '../order-tracker';
import {
  aimingText,
  B1_TEXT,
  deployOutcomeText,
  deployQueuedText,
  morphIssuedText,
  morphRecordText,
  noReadyText,
  resumeText,
  seconds,
  targetReasonText,
} from './b1-wording';
import { DeployQueue } from './deploy-queue';
import { Targeting, type TargetMode } from './targeting';

export interface B1Deps {
  readonly controller: MatchController;
  /** True while the match clock is stopped (briefing or pause). */
  paused(): boolean;
  /** Render-only sprite scale of the preset (for the hexagon pick tolerance). */
  displayScale(): number;
}

export interface DeployRecord {
  readonly command: DeployCommand;
  /** 'queued' until the simulation applied it, then its outcome code. */
  outcome: number;
}

export interface B1View {
  mode: TargetMode;
  group: number;
  nextId: number;
  /** Ready Blockers not reserved by a queued deploy. */
  usableReady: number;
  queuedDeploys: number;
  own: ArmyAccounting;
  enemy: ArmyAccounting;
  /** Conversions the player can still make this match (queued Morph claims removed). */
  conversionsLeft: number;
  enemyUniqueCaught: number;
  /** Seconds text of the soonest own field expiry / enemy thaw ('' if none). */
  soonestField: string;
  soonestThaw: string;
  selectedRacers: number;
  selected: number;
  message: string;
  lastMorph: string;
  lastDeploy: string;
  next: string;
  closed: boolean;
  morphEnabled: boolean;
  readyEnabled: boolean;
  cancelEnabled: boolean;
  resumeEnabled: boolean;
}

export class B1Core {
  readonly sys: FreezeFieldSystem;
  readonly queue: DeployQueue;
  readonly targeting: Targeting;
  readonly tracker: OrderTracker;
  private world: World;
  private claims: Uint8Array;
  private message = '';
  messageVersion = 0;
  /** Hover point (world units) and its validity, for the targeting preview. */
  hoverX = NaN;
  hoverY = NaN;
  hoverReason = TARGET_OK;
  private lastDeployRec: DeployRecord | null = null;
  private frozen = false;
  /** Bumped by deploy outcome / mode / hover changes (panel and layer change detection). */
  version = 0;

  constructor(private readonly deps: B1Deps) {
    const c = deps.controller;
    this.world = c.world;
    this.sys = createFreezeFieldSystem(this.world);
    this.queue = new DeployQueue(c.team, this.world.capacity);
    this.targeting = new Targeting(this.world.capacity);
    this.tracker = new OrderTracker(this.world, c);
    this.claims = new Uint8Array(this.world.capacity);
  }

  private get c(): MatchController {
    return this.deps.controller;
  }

  get lastMessage(): string {
    return this.message;
  }

  get lastDeploy(): DeployRecord | null {
    return this.lastDeployRec;
  }

  get isClosed(): boolean {
    return this.frozen || !this.c.accepting || this.world.match.result !== RESULT_NONE;
  }

  private say(text: string): void {
    if (text !== this.message) {
      this.message = text;
      this.messageVersion++;
    }
  }

  /** A completed, unspent, own Blocker (Ready), regardless of queued deploys. */
  isReady(i: number): boolean {
    const w = this.world;
    return (
      w.team[i] === this.c.team &&
      w.alive[i] === 1 &&
      w.state[i] === STATE_STAGED &&
      this.sys.deployStatus(i) === DEPLOY_NONE
    );
  }

  /** Ready and not reserved by a queued deploy. */
  usable(i: number): boolean {
    return this.isReady(i) && !this.queue.isReserved(i);
  }

  private readonly usableFn = (i: number): boolean => this.usable(i);

  // ------------------------------------------------------------ actions

  /** B: the production Morph path on the Racer selection (unchanged). */
  morph(): Command | null {
    if (this.isClosed) {
      this.say(B1_TEXT.matchOver);
      return null;
    }
    const c = this.c;
    const w = this.world;
    const ids = c.selection.snapshot();
    if (ids.length === 0) {
      this.say(B1_TEXT.noSelection);
      return null;
    }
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
    if (racers === 0) {
      this.say(B1_TEXT.noRacers);
      return null;
    }
    const room = c.pendingClaims(this.claims);
    const fb = c.morph();
    if (fb.command) this.tracker.noteMorph(fb.command, fb);
    this.say(morphIssuedText(racers, room, this.deps.paused()));
    return fb.command;
  }

  /** H: unavailable in B.1 (decision D10). Never issues a command. */
  hold(): void {
    this.say(B1_TEXT.holdUnavailable);
  }

  /** Q / Select Ready. */
  selectReady(): void {
    if (this.isClosed) {
      this.say(B1_TEXT.matchOver);
      return;
    }
    const n = this.targeting.selectAll(this.world.capacity, this.usableFn);
    if (n === 0) {
      const own = this.sys.accounting(this.world, this.c.team, emptyAccounting());
      if (this.targeting.mode === 'exhausted') this.say(B1_TEXT.exhausted);
      else this.say(noReadyText(own.transforming, this.conversionsLeft()));
    } else {
      this.say(aimingText(n, this.targeting.next(this.world.capacity, this.usableFn)));
    }
    this.version++;
  }

  /** Esc / Cancel: leave AIMING or EXHAUSTED; consumes nothing. Returns true if it did. */
  cancel(): boolean {
    if (this.targeting.mode === 'racers') return false;
    this.targeting.exit();
    this.say(B1_TEXT.backToRacers);
    this.version++;
    return true;
  }

  /** A deliberate Racer selection (click elsewhere, drag, Ctrl+A) ends targeting. */
  exitForSelection(): void {
    if (this.targeting.mode === 'racers') return;
    this.targeting.exit();
    this.say(B1_TEXT.backToRacers);
    this.version++;
  }

  /**
   * Right button pressed at screen (sx, sy). Returns true when the press is
   * consumed (AIMING or EXHAUSTED): then NO Racer Move can result from it.
   */
  rightClick(sx: number, sy: number): boolean {
    const mode = this.targeting.mode;
    if (mode === 'racers') return false;
    if (this.isClosed) {
      this.say(B1_TEXT.matchOver);
      return true;
    }
    if (mode === 'exhausted') {
      this.say(B1_TEXT.exhausted);
      return true;
    }
    const cam = this.c.camera;
    const x = cam.screenToWorldX(sx);
    const y = cam.screenToWorldY(sy);
    const reason = deployTargetReason(this.world, x, y);
    if (reason !== TARGET_OK) {
      this.say(targetReasonText(reason, eggExclusion(this.world)));
      this.version++;
      return true;
    }
    const i = this.targeting.next(this.world.capacity, this.usableFn);
    if (i < 0) {
      this.targeting.prune(this.world.capacity, this.usableFn);
      this.say(B1_TEXT.exhausted);
      this.version++;
      return true;
    }
    const cmd = this.queue.issue(this.world.tick, i, x, y);
    this.targeting.remove(i);
    if (cmd) this.lastDeployRec = { command: cmd, outcome: -1 };
    this.say(
      deployQueuedText(
        this.deps.paused(),
        this.targeting.count,
        FREEZE_FIELD.freezeSeconds,
        FREEZE_FIELD.lifetimeSeconds,
      ),
    );
    this.version++;
    return true;
  }

  /**
   * Left button pressed. In AIMING / EXHAUSTED a press on a Ready hexagon picks
   * it (Shift toggles) and is consumed; any other press is a deliberate
   * selection: targeting ends and the normal selection proceeds (false).
   */
  leftDown(sx: number, sy: number, shift: boolean): boolean {
    if (this.targeting.mode === 'racers') return false;
    const i = this.pickReady(sx, sy);
    if (i >= 0 && !this.isClosed) {
      if (shift && this.targeting.mode === 'aiming') this.targeting.toggle(i);
      else this.targeting.pickOnly(i);
      this.say(
        aimingText(this.targeting.count, this.targeting.next(this.world.capacity, this.usableFn)),
      );
      this.version++;
      return true;
    }
    this.exitForSelection();
    return false;
  }

  /** Nearest usable Ready Blocker under the cursor, or -1. */
  pickReady(sx: number, sy: number): number {
    const cam = this.c.camera;
    const x = cam.screenToWorldX(sx);
    const y = cam.screenToWorldY(sy);
    const w = this.world;
    const tol = B1_VISUALS.pickPx / cam.scale;
    let best = -1;
    let bd = Infinity;
    for (let i = 0; i < w.capacity; i++) {
      if (!this.usable(i)) continue;
      const r = Math.max(w.roles.radius[i] * this.deps.displayScale(), tol);
      const d = Math.hypot(w.posX[i] - x, w.posY[i] - y);
      if (d <= r && d < bd) {
        bd = d;
        best = i;
      }
    }
    return best;
  }

  /** Pointer moved (screen px); NaN hides the preview. */
  hover(sx: number, sy: number): void {
    const cam = this.c.camera;
    const x = Number.isFinite(sx) ? cam.screenToWorldX(sx) : NaN;
    const y = Number.isFinite(sy) ? cam.screenToWorldY(sy) : NaN;
    if (x === this.hoverX && y === this.hoverY) return;
    this.hoverX = x;
    this.hoverY = y;
    this.hoverReason = Number.isFinite(x) ? deployTargetReason(this.world, x, y) : TARGET_OK;
    this.version++;
  }

  noteResume(command: Command | null): void {
    if (command === null) {
      if (this.c.selection.count === 0) this.say(B1_TEXT.noSelection);
      return;
    }
    this.say(resumeText(command.ids.length, this.deps.paused()));
  }

  // ------------------------------------------------------------ step boundary

  /** Right before step(): hand this tick's deploys to the extension. */
  beforeStep(): void {
    if (this.isClosed) return;
    this.sys.stage(this.queue.take(this.world.tick));
  }

  /** After every step(world, applied, sys). */
  afterStep(applied: readonly Command[]): void {
    const w = this.world;
    this.tracker.afterStep(applied);
    const rec = this.lastDeployRec;
    if (rec && rec.outcome < 0) {
      const o = this.sys.deployOutcome(rec.command.team, rec.command.seq);
      if (o >= 0) {
        rec.outcome = o;
        // Replace a stale "queued" line with the confirmed outcome.
        let text = deployOutcomeText(rec.command.seq, o, FREEZE_FIELD.lifetimeSeconds);
        if (this.targeting.mode === 'exhausted') text += ` ${B1_TEXT.exhausted}`;
        this.say(text);
        this.version++;
      }
    }
    // Transformed (Ready) and spent units leave the Racer selection at once;
    // the simulation rejects any stale ID anyway (OUTCOME_INVALID).
    this.c.selection.prune(w, this.c.team);
    this.targeting.prune(w.capacity, this.usableFn);
    if (w.match.result !== RESULT_NONE && !this.frozen) {
      this.frozen = true;
      this.tracker.freeze();
      this.targeting.exit();
      this.queue.clear(w.capacity);
      this.say(B1_TEXT.matchOver);
      this.version++;
    }
  }

  // ------------------------------------------------------------ views

  /** Conversions still possible this match after queued Morph claims. */
  conversionsLeft(): number {
    return this.c.pendingClaims(this.claims);
  }

  /** Top-bar / result "Swimming": Racers (potential winners, frozen included). */
  racerCount(team: number): number {
    return this.sys.accounting(this.world, team, emptyAccounting()).racers;
  }

  view(): B1View {
    const w = this.world;
    const c = this.c;
    const team = c.team;
    const enemyTeam = 1 - team;
    const own = this.sys.accounting(w, team, emptyAccounting());
    const enemy = this.sys.accounting(w, enemyTeam, emptyAccounting());
    const hz = w.config.sim.tickRate;
    const tick = w.tick;
    let usableReady = 0;
    let thaw = -1;
    for (let i = 0; i < w.capacity; i++) {
      if (this.usable(i)) usableReady++;
      if (w.team[i] === enemyTeam) {
        const left = this.sys.frozenLeft(i, tick);
        if (left > 0 && (thaw < 0 || left < thaw)) thaw = left;
      }
    }
    let field = -1;
    const fv = { active: false, unit: -1, team: 0, x: 0, y: 0, start: 0, end: 0, captures: 0 };
    for (let k = 0; k < this.sys.fieldCount; k++) {
      this.sys.fieldView(k, fv);
      if (!fv.active || fv.team !== team) continue;
      const left = fv.end - tick;
      if (field < 0 || left < field) field = left;
    }
    const ids = c.selection.snapshot();
    let selectedRacers = 0;
    for (let k = 0; k < ids.length; k++) {
      const i = ids[k];
      if (w.roles.role[i] === ROLE_RACER && w.roles.morphing[i] === 0) selectedRacers++;
    }
    const closed = this.isClosed;
    const conversionsLeft = this.conversionsLeft();
    const lm = this.tracker.lastMorph;
    const capPercent = Math.round(w.config.roles.blocker.capFraction * 100);
    const lastMorph = lm ? morphRecordText(lm, this.deps.paused(), capPercent) : '';
    const ld = this.lastDeployRec;
    const lastDeploy = ld
      ? ld.outcome < 0
        ? this.deps.paused()
          ? `Deploy #${ld.command.seq}: queued — press Space.`
          : `Deploy #${ld.command.seq}: sent…`
        : deployOutcomeText(ld.command.seq, ld.outcome, FREEZE_FIELD.lifetimeSeconds)
      : '';
    const mode = this.targeting.mode;
    let next: string;
    if (closed) next = 'Match over — press R to play again.';
    else if (mode === 'exhausted') next = 'Press Esc (or Cancel) to return to Racer controls.';
    else if (mode === 'aiming') next = 'Right-click a point ahead of Amber · Esc back to Racers';
    else if (usableReady > 0) next = 'Press Q (Select Ready) to aim a Ready Blocker.';
    else if (own.transforming > 0) next = 'Transforming… about 1 s when not crowded.';
    else if (conversionsLeft > 0 && selectedRacers > 0)
      next = 'Press B to turn the selected Racers into Blockers.';
    else if (conversionsLeft > 0) next = 'Drag-select a few trailing Racers, then press B.';
    else next = 'All Blockers for this match are used or deployed — race to win, or press R.';
    return {
      mode,
      group: this.targeting.count,
      nextId: this.targeting.next(w.capacity, this.usableFn),
      usableReady,
      queuedDeploys: this.queue.pending.length,
      own,
      enemy,
      conversionsLeft,
      enemyUniqueCaught: this.sys.uniqueCaught(enemyTeam),
      soonestField: field >= 0 ? seconds(field, hz) : '',
      soonestThaw: thaw >= 0 ? seconds(thaw, hz) : '',
      selectedRacers,
      selected: ids.length,
      message: this.message,
      lastMorph,
      lastDeploy,
      next,
      closed,
      morphEnabled: !closed && selectedRacers > 0 && conversionsLeft > 0,
      readyEnabled: !closed && usableReady > 0,
      cancelEnabled: mode !== 'racers',
      resumeEnabled: !closed && ids.length > 0,
    };
  }

  // ------------------------------------------------------------ lifecycle

  /** Restart (resetMatch already reset the world; the controller cleared its queue). */
  reset(): void {
    this.sys.reset();
    this.queue.clear(this.world.capacity);
    this.targeting.exit();
    this.tracker.reset();
    this.lastDeployRec = null;
    this.frozen = false;
    this.say('');
    this.version++;
  }

  /** Population change: a new world. */
  setWorld(world: World): void {
    this.world = world;
    this.sys.setWorld(world);
    this.queue.clear(world.capacity);
    this.targeting.resize(world.capacity);
    this.tracker.setWorld(world);
    this.claims = new Uint8Array(world.capacity);
    this.lastDeployRec = null;
    this.frozen = false;
    this.say('');
    this.version++;
  }

  get currentWorld(): World {
    return this.world;
  }
}
