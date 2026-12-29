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
  destinationClearance,
  PROJECT_ADJUSTED,
  PROJECT_INVALID,
  projectDestination,
  RESULT_NONE,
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

const projected = new Float64Array(2);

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

  constructor(
    public world: World,
    readonly camera: Camera,
    readonly team: number = TEAM_BLUE,
  ) {
    this.selection = new Selection(world.capacity);
    this.queue = new CommandQueue(team, this.log);
  }

  /** The world was rebuilt (population change). */
  setWorld(world: World): void {
    this.world = world;
    this.selection = new Selection(world.capacity);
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

  /** Commands for the step about to run (recorded in the log). */
  commandsForStep(): readonly Command[] {
    return this.queue.take(this.world.tick);
  }
}
