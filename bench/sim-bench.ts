/**
 * Headless benchmark harness (Node). Phase 1D extends this to full simulation
 * ticks at 1k / 5k / 10k per side in open-field and bottleneck scenarios.
 * For now it measures the seeded RNG, which every sim system depends on.
 */
import { performance } from 'node:perf_hooks';
import { createRng, nextFloat } from '../src/sim/rng';

function bench(label: string, iterations: number, fn: () => void): void {
  for (let i = 0; i < 3; i++) fn(); // warm-up
  const samples: number[] = [];
  for (let i = 0; i < iterations; i++) {
    const t0 = performance.now();
    fn();
    samples.push(performance.now() - t0);
  }
  samples.sort((a, b) => a - b);
  const p50 = samples[Math.floor(samples.length * 0.5)];
  const p95 = samples[Math.floor(samples.length * 0.95)];
  console.log(`${label.padEnd(36)} p50 ${p50.toFixed(3)} ms   p95 ${p95.toFixed(3)} ms`);
}

const rng = createRng(1);
let sink = 0;
bench('rng: 1,000,000 floats', 30, () => {
  for (let i = 0; i < 1_000_000; i++) sink += nextFloat(rng);
});
console.log(`(sink ${sink.toFixed(0)})`);
console.log(`node ${process.version} on ${process.platform}/${process.arch}`);
