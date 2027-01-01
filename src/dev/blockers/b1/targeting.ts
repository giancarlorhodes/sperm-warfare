/**
 * B.1 targeting modes (development only; pure, no DOM). Revision 2, C3:
 *
 *   RACERS ──Q [Ready>0]──► AIMING (group n) ──last deploy──► EXHAUSTED (0)
 *     ▲                        │  right-click valid: one deploy, n-1        │ right-click: message only,
 *     │                        │  right-click invalid: nothing spent         │ NEVER a command
 *     └── Esc / Cancel / deliberate selection / restart / result ◄──────────┘
 *
 * The Ready group is its own mask, separate from the Racer Selection (Ready
 * units are never selectable as Racers), so a right-click can never both spend
 * a Blocker and move Racers. Next = the lowest group ID not reserved.
 */
export type TargetMode = 'racers' | 'aiming' | 'exhausted';

export class Targeting {
  mode: TargetMode = 'racers';
  private group: Uint8Array;
  private n = 0;
  /** Bumped on every change (cheap change detection for the panel). */
  version = 0;

  constructor(capacity: number) {
    this.group = new Uint8Array(capacity);
  }

  get count(): number {
    return this.n;
  }

  has(i: number): boolean {
    return this.group[i] === 1;
  }

  resize(capacity: number): void {
    this.group = new Uint8Array(capacity);
    this.n = 0;
    this.mode = 'racers';
    this.version++;
  }

  /** Back to Racer controls (Esc, Cancel, deliberate selection, restart, result). */
  exit(): void {
    if (this.mode === 'racers' && this.n === 0) return;
    this.group.fill(0);
    this.n = 0;
    this.mode = 'racers';
    this.version++;
  }

  /** Q: the group becomes every Ready unit (`ready(i)`); returns the group size. */
  selectAll(capacity: number, ready: (i: number) => boolean): number {
    this.group.fill(0);
    this.n = 0;
    for (let i = 0; i < capacity; i++) {
      if (ready(i)) {
        this.group[i] = 1;
        this.n++;
      }
    }
    if (this.n > 0) this.mode = 'aiming';
    this.version++;
    return this.n;
  }

  /** Click on a Ready hexagon: the group becomes just that unit. */
  pickOnly(i: number): void {
    this.group.fill(0);
    this.group[i] = 1;
    this.n = 1;
    this.mode = 'aiming';
    this.version++;
  }

  /** Shift+click on a Ready hexagon: toggle it (the group keeps at least one). */
  toggle(i: number): void {
    if (this.group[i] === 1) {
      if (this.n <= 1) return;
      this.group[i] = 0;
      this.n--;
    } else {
      this.group[i] = 1;
      this.n++;
    }
    this.mode = 'aiming';
    this.version++;
  }

  /** The next Blocker to spend: lowest group ID that `usable` accepts; -1 if none. */
  next(capacity: number, usable: (i: number) => boolean): number {
    if (this.n === 0) return -1;
    for (let i = 0; i < capacity; i++) if (this.group[i] === 1 && usable(i)) return i;
    return -1;
  }

  /** A deploy was queued for i (or i is no longer usable): drop it; empty → EXHAUSTED. */
  remove(i: number): void {
    if (this.group[i] === 0) return;
    this.group[i] = 0;
    this.n--;
    if (this.n === 0 && this.mode === 'aiming') this.mode = 'exhausted';
    this.version++;
  }

  /** Drops group members that `usable` rejects (spent, rejected, restarted). */
  prune(capacity: number, usable: (i: number) => boolean): void {
    if (this.n === 0) return;
    for (let i = 0; i < capacity; i++) {
      if (this.group[i] === 1 && !usable(i)) this.remove(i);
    }
  }
}
