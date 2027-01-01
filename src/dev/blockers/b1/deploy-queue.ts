/**
 * B.1 deploy command queue (development only; app layer).
 *
 * - Authority: fixed team; the simulation re-validates every deploy.
 * - Timing: stamped with world.tick (the next tick to run). While paused the
 *   deploys wait; the first step after resuming applies them in seq order,
 *   always after that tick's core commands (sim/ext/freeze-field.ts).
 * - Reservation: a queued deploy reserves its source Blocker, so repeated
 *   clicks can never spend the same Blocker twice. take() releases the
 *   reservation: the simulation then decides (deployed, or rejected and still
 *   Ready).
 * - Log: every deploy handed to the simulation, for replay; `complete` turns
 *   false if the log overflows (a replay then reports "not verifiable").
 */
import type { DeployCommand } from '../../../sim/ext/freeze-field';

export class DeployQueue {
  private seq = 0;
  private items: DeployCommand[] = [];
  private reserved: Uint8Array;
  readonly log: DeployCommand[] = [];
  private logFull = false;

  constructor(
    readonly team: number,
    capacity: number,
    private readonly logLimit = 4096,
  ) {
    this.reserved = new Uint8Array(capacity);
  }

  get pending(): readonly DeployCommand[] {
    return this.items;
  }

  get complete(): boolean {
    return !this.logFull;
  }

  isReserved(i: number): boolean {
    return i >= 0 && i < this.reserved.length && this.reserved[i] === 1;
  }

  /** Queues one deploy; null if the source is already reserved by a queued deploy. */
  issue(tick: number, id: number, x: number, y: number): DeployCommand | null {
    if (id < 0 || id >= this.reserved.length || this.reserved[id] === 1) return null;
    const cmd: DeployCommand = { tick, seq: ++this.seq, team: this.team, id, x, y };
    this.items.push(cmd);
    this.reserved[id] = 1;
    return cmd;
  }

  /** Deploys for the step about to run at `tick` (recorded); stale ones are dropped. */
  take(tick: number): readonly DeployCommand[] {
    if (this.items.length === 0) return this.items;
    const out = this.items.filter((c) => c.tick === tick);
    for (const c of this.items) if (c.tick <= tick) this.reserved[c.id] = 0;
    this.items = this.items.filter((c) => c.tick > tick);
    for (const c of out) {
      if (this.log.length < this.logLimit) this.log.push(c);
      else this.logFull = true;
    }
    return out;
  }

  /** Restart / population change: pending deploys, reservations, sequence and log. */
  clear(capacity = this.reserved.length): void {
    this.items = [];
    this.seq = 0;
    if (capacity !== this.reserved.length) this.reserved = new Uint8Array(capacity);
    else this.reserved.fill(0);
    this.log.length = 0;
    this.logFull = false;
  }
}
