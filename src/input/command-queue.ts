/**
 * Player command queue (app layer).
 *
 * - Authority: the queue's team is fixed at construction (the player's team);
 *   nothing in the input layer can issue commands for another team. The
 *   simulation additionally drops any ID that is not of the command's team.
 * - Snapshots: issue() copies the IDs into a new array, sorted ascending and
 *   de-duplicated, so later selection changes never alter a pending or
 *   recorded command.
 * - Timing: commands are stamped with world.tick, the next tick to run.
 *   While paused they wait in `pending` (drawn as queued); the first step
 *   after resuming applies them in seq order.
 */
import {
  CMD_HOLD,
  CMD_MORPH,
  CMD_MOVE,
  CMD_RESUME,
  normalizeIds,
  type Command,
  type CommandKind,
} from '../sim';
import type { CommandLog } from '../loop/recorder';

export class CommandQueue {
  private seq = 0;
  private items: Command[] = [];

  constructor(
    readonly team: number,
    private readonly log: CommandLog,
  ) {}

  /** Commands waiting for the next tick. */
  get pending(): readonly Command[] {
    return this.items;
  }

  private issue(
    kind: CommandKind,
    tick: number,
    ids: Int32Array,
    x: number,
    y: number,
  ): Command | null {
    const copy = Int32Array.from(ids);
    const n = normalizeIds(copy);
    if (n === 0) return null;
    const cmd: Command = {
      tick,
      seq: ++this.seq,
      team: this.team,
      kind,
      ids: n === copy.length ? copy : copy.slice(0, n),
      x,
      y,
    };
    this.items.push(cmd);
    return cmd;
  }

  issueMove(tick: number, ids: Int32Array, x: number, y: number): Command | null {
    return this.issue(CMD_MOVE, tick, ids, x, y);
  }

  issueResume(tick: number, ids: Int32Array): Command | null {
    return this.issue(CMD_RESUME, tick, ids, 0, 0);
  }

  issueMorph(tick: number, ids: Int32Array): Command | null {
    return this.issue(CMD_MORPH, tick, ids, 0, 0);
  }

  issueHold(tick: number, ids: Int32Array): Command | null {
    return this.issue(CMD_HOLD, tick, ids, 0, 0);
  }

  /**
   * Hands the commands for the step about to run (at `tick`) to the caller and
   * records them. Stale commands (stamped for an earlier tick, which the app
   * never produces) are dropped, so the log holds exactly what the simulation
   * was given.
   */
  take(tick: number): readonly Command[] {
    if (this.items.length === 0) return this.items;
    const out = this.items.filter((c) => c.tick === tick);
    this.items = this.items.filter((c) => c.tick > tick);
    for (const c of out) this.log.record(c);
    return out;
  }

  /** Clears pending commands and the sequence counter (restart / mode switch). */
  clear(): void {
    this.items = [];
    this.seq = 0;
  }
}
