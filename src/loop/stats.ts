/** Rolling window of samples (e.g. tick times in ms) with mean and percentiles. */
export class RollingStats {
  private readonly samples: Float64Array;
  private readonly sorted: Float64Array;
  private next = 0;
  private filled = 0;

  constructor(readonly capacity: number) {
    this.samples = new Float64Array(capacity);
    this.sorted = new Float64Array(capacity);
  }

  push(value: number): void {
    this.samples[this.next] = value;
    this.next = (this.next + 1) % this.capacity;
    if (this.filled < this.capacity) this.filled++;
  }

  get count(): number {
    return this.filled;
  }

  mean(): number {
    if (this.filled === 0) return 0;
    let sum = 0;
    for (let i = 0; i < this.filled; i++) sum += this.samples[i];
    return sum / this.filled;
  }

  /** Nearest-rank percentile, p in [0, 100]. Intended for throttled (HUD-rate) calls. */
  percentile(p: number): number {
    const n = this.filled;
    if (n === 0) return 0;
    const view = this.sorted.subarray(0, n);
    view.set(this.samples.subarray(0, n));
    view.sort();
    const rank = Math.min(n - 1, Math.max(0, Math.ceil((p / 100) * n) - 1));
    return view[rank];
  }

  clear(): void {
    this.next = 0;
    this.filled = 0;
  }
}
