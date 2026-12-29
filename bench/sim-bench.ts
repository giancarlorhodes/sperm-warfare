/**
 * Headless simulation benchmark (Node, V8). Run with `npm run bench`.
 *
 * 1. Tick cost: scenarios open / bottleneck / egg / orbit at 1k, 5k and 10k per side,
 *    fixed sizing (like-for-like) and scaled sizing (what the game uses).
 *    60 warm-up ticks, then 300 measured ticks. Reports p50 / p95 / max tick
 *    ms, mean separation candidates and accepted neighbours per tick, and
 *    collision fallbacks.
 * 2. Route timing: the default match raced to completion; arrival times,
 *    congestion per team and lane, and orbit / absorption totals.
 * 3. Reset cost: resetMatch (buffer reuse) after a full race, 50 times.
 *
 * Optional args: `--quick` (1k only), `--ticks=N`.
 * Measurements only: no targets are asserted here.
 */
import { cpus } from 'node:os';
import { performance } from 'node:perf_hooks';
import { LANE_CHANNEL, LANE_COUNT } from '../src/config/arena';
import { buildMatchConfig } from '../src/config';
import type { PopulationName, Sizing } from '../src/config/presets';
import {
  arrivedCount,
  createMatch,
  resetMatch,
  routeLength,
  step,
  STATE_SWIMMING,
  TEAM_BLUE,
  TEAM_RED,
} from '../src/sim';
import { buildScenario, type ScenarioName } from './scenarios';

/** Units per side as a short label: 100 stays 100, 1000 becomes 1k. */
const sizeLabel = (n: number): string => (n < 1000 ? String(n) : `${(n / 1000).toFixed(0)}k`);

const args = process.argv.slice(2);
const quick = args.includes('--quick');
const ticksArg = args.find((a) => a.startsWith('--ticks='));
const MEASURED = ticksArg ? Number(ticksArg.slice(8)) : 300;
const WARMUP = 60;
const SEED = 20261221;

function pct(sorted: Float64Array, p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}

function runTickBench(scenario: ScenarioName, preset: PopulationName, sizing: Sizing): void {
  const config = buildMatchConfig(preset, sizing);
  const world = buildScenario(scenario, config, SEED);
  for (let t = 0; t < WARMUP; t++) step(world);
  const times = new Float64Array(MEASURED);
  let candidates = 0;
  let accepted = 0;
  let swimmingSum = 0;
  for (let t = 0; t < MEASURED; t++) {
    const t0 = performance.now();
    step(world);
    times[t] = performance.now() - t0;
    candidates += world.stats.candidatesChecked;
    accepted += world.stats.neighborsAccepted;
    swimmingSum += world.grid.count;
  }
  times.sort();
  const n = MEASURED;
  const arrived = arrivedCount(world, TEAM_BLUE) + arrivedCount(world, TEAM_RED);
  console.log(
    [
      scenario.padEnd(10),
      sizeLabel(config.perTeam).padStart(4),
      sizing.padEnd(6),
      `p50 ${pct(times, 50).toFixed(2).padStart(6)}`,
      `p95 ${pct(times, 95).toFixed(2).padStart(6)}`,
      `max ${times[n - 1].toFixed(2).padStart(6)} ms`,
      `cand/tick ${Math.round(candidates / n)
        .toString()
        .padStart(7)}`,
      `acc/tick ${Math.round(accepted / n)
        .toString()
        .padStart(7)}`,
      `cand/unit ${(candidates / Math.max(1, swimmingSum)).toFixed(1).padStart(5)}`,
      `fallbacks ${world.stats.totalCollisionFallbacks}`,
      `arrived ${arrived}`,
      `orbit ${world.stats.orbiting[0] + world.stats.orbiting[1]}`,
      `absorbed ${world.stats.absorbed[0] + world.stats.absorbed[1]}`,
    ].join('  '),
  );
}

function runRouteTiming(): void {
  const config = buildMatchConfig('reference');
  const world = createMatch(config, SEED);
  const slots = 2 * LANE_COUNT;
  const routeSum = new Float64Array(slots);
  const count = new Float64Array(slots);
  const maxSpeedSum = new Float64Array(slots);
  const speedRatioSum = new Float64Array(slots);
  const speedSamples = new Float64Array(slots);
  for (let i = 0; i < world.capacity; i++) {
    const s = world.team[i] * LANE_COUNT + world.lane[i];
    routeSum[s] += routeLength(
      world.posX[i],
      world.posY[i],
      world.arena.lanes[world.team[i]][world.lane[i]],
    );
    maxSpeedSum[s] += world.maxSpeed[i];
    count[s]++;
  }
  const maxTicks = 180 * config.sim.tickRate;
  let t = 0;
  let firstTick = -1;
  let tick90 = -1;
  for (; t < maxTicks; t++) {
    step(world);
    const done = arrivedCount(world, TEAM_BLUE) + arrivedCount(world, TEAM_RED);
    if (firstTick < 0 && done > 0) firstTick = world.tick;
    if (tick90 < 0 && done >= 0.9 * world.capacity) tick90 = world.tick;
    for (let i = 0; i < world.capacity; i++) {
      if (world.state[i] !== STATE_SWIMMING) continue;
      const s = world.team[i] * LANE_COUNT + world.lane[i];
      speedRatioSum[s] += world.speed[i] / world.maxSpeed[i];
      speedSamples[s]++;
    }
    if (arrivedCount(world, TEAM_BLUE) + arrivedCount(world, TEAM_RED) === world.capacity) break;
  }
  const rate = config.sim.tickRate;
  console.log(
    `\nRoute timing: preset ${config.preset} (${config.perTeam}/side, ${config.sizing}), seed ${SEED}; ` +
      `all arrived after ${((t + 1) / rate).toFixed(1)} s simulated; fallbacks ${world.stats.totalCollisionFallbacks}`,
  );
  console.log(
    `first arrival ${(firstTick / rate).toFixed(1)} s; 90% arrived ${(tick90 / rate).toFixed(1)} s; ` +
      `orbiting ${world.stats.orbiting[0]} / ${world.stats.orbiting[1]}, ` +
      `absorbed ${world.stats.absorbed[0]} / ${world.stats.absorbed[1]} (blue / red)`,
  );
  const st = world.stats;
  for (const team of [TEAM_BLUE, TEAM_RED]) {
    for (let lane = 0; lane < LANE_COUNT; lane++) {
      const s = team * LANE_COUNT + lane;
      const meanTick = st.arrivalTickSum[s] / st.arrived[s];
      const route = routeSum[s] / count[s];
      const freeFlow = route / (maxSpeedSum[s] / count[s]); // seconds at max speed, no turns
      console.log(
        [
          `${team === TEAM_BLUE ? 'blue' : 'red '} ${lane === LANE_CHANNEL ? 'channel' : 'flank  '}`,
          `n ${st.arrived[s]}`,
          `route ${route.toFixed(0)} wu`,
          `first ${(st.firstArrivalTick[s] / rate).toFixed(1)} s`,
          `mean ${(meanTick / rate).toFixed(1)} s`,
          `last ${(st.lastArrivalTick[s] / rate).toFixed(1)} s`,
          `free-flow ${freeFlow.toFixed(1)} s`,
          `efficiency ${((freeFlow / (meanTick / rate)) * 100).toFixed(0)}%`,
          `mean speed/max ${((speedRatioSum[s] / speedSamples[s]) * 100).toFixed(0)}%`,
        ].join('  '),
      );
    }
  }
}

function runResetBench(): void {
  for (const preset of presets) {
    const config = buildMatchConfig(preset);
    const world = createMatch(config, SEED);
    const times = new Float64Array(50);
    for (let k = 0; k < 50; k++) {
      for (let t = 0; t < 30; t++) step(world);
      const t0 = performance.now();
      resetMatch(world, SEED + k);
      times[k] = performance.now() - t0;
    }
    times.sort();
    console.log(
      `reset ${preset.padEnd(6)} ${sizeLabel(config.perTeam)}/side scaled  ` +
        `50 resets: p50 ${pct(times, 50).toFixed(2)} ms  max ${times[49].toFixed(2)} ms`,
    );
  }
}

console.log(
  `Sperm Warfare sim bench — node ${process.version}, ${process.platform}/${process.arch}, ${cpus()[0]?.model ?? 'unknown CPU'}`,
);
console.log(
  `seed ${SEED}, ${WARMUP} warm-up + ${MEASURED} measured ticks per run (tick = ${(1000 / 30).toFixed(1)} ms budget at 30 Hz)\n`,
);
// The four playable presets, then the internal reference and large-scale benchmark populations.
const presets: PopulationName[] = quick
  ? ['reference']
  : ['squad', 'tactical', 'skirmish', 'battle', 'reference', 'bench5k', 'bench10k'];
for (const sizing of ['fixed', 'scaled'] as Sizing[]) {
  for (const scenario of ['open', 'bottleneck', 'egg', 'orbit'] as ScenarioName[]) {
    for (const preset of presets) runTickBench(scenario, preset, sizing);
  }
  console.log('');
}
runRouteTiming();
console.log('');
runResetBench();
