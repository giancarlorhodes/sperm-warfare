/**
 * Seeded scenario builders shared by the benchmark and the tests.
 *
 * Each builder starts from createMatch (so traits, lane offsets and noise keys
 * are the normal seeded values) and then repositions the units. Blue units are
 * placed first; Red units are always the exact mirror image of their Blue
 * partner, so every scenario is fair by construction.
 */
import { LANE_CHANNEL } from '../src/config/arena';
import type { MatchConfig } from '../src/config';
import { createMatch, isClear, step, STATE_SWIMMING, type World } from '../src/sim';
import { createRng, range } from '../src/sim/rng';

export type ScenarioName = 'open' | 'bottleneck' | 'egg' | 'orbit';

/** Places unit i at (x, y), facing (hx, hy) (normalised here), at rest. */
export function placeUnit(
  world: World,
  i: number,
  x: number,
  y: number,
  hx: number,
  hy: number,
  lane: number,
  waypoint = 0,
): void {
  const len = Math.hypot(hx, hy) || 1;
  world.posX[i] = world.prevX[i] = x;
  world.posY[i] = world.prevY[i] = y;
  world.headX[i] = world.prevHeadX[i] = hx / len;
  world.headY[i] = world.prevHeadY[i] = hy / len;
  world.speed[i] = 0;
  world.lane[i] = lane;
  world.waypoint[i] = waypoint;
  world.state[i] = STATE_SWIMMING;
  world.alive[i] = 1;
}

/** Copies every Blue unit's placement to its Red mirror partner. */
export function mirrorPlacements(world: World): void {
  const w = world.arena.width;
  for (let i = 0; i < world.perTeam; i++) {
    placeUnit(
      world,
      world.perTeam + i,
      w - world.posX[i],
      world.posY[i],
      -world.headX[i],
      world.headY[i],
      world.lane[i],
      world.waypoint[i],
    );
    world.alive[world.perTeam + i] = world.alive[i];
  }
}

/** Keeps only the listed units alive (for isolated unit tests). */
export function isolate(world: World, ids: readonly number[]): void {
  world.alive.fill(0);
  for (const i of ids) world.alive[i] = 1;
}

/**
 * Bottleneck: every unit of both armies starts in a dense band below the
 * shared central channel and takes the channel lane, so the whole population
 * funnels through the narrowest point of the map. Stress case for
 * separation, collision and the grid.
 */
export function bottleneckScenario(config: MatchConfig, seed: number): World {
  const world = createMatch(config, seed);
  const rng = createRng(seed ^ 0x9e3779b9);
  const r = config.racer.radius;
  const mouth = world.arena.lanes[0][LANE_CHANNEL][0];
  for (let i = 0; i < world.perTeam; i++) {
    let x = 0;
    let y = 0;
    for (let a = 0; a < 1000; a++) {
      x = range(rng, 900, 3100);
      y = range(rng, 2040, 2370);
      if (isClear(world.arena, x, y, r)) break;
    }
    placeUnit(world, i, x, y, mouth.x - x, mouth.y - y, LANE_CHANNEL, 0);
  }
  mirrorPlacements(world);
  return world;
}

/**
 * Egg convergence: every unit starts on a ring around the egg, already on its
 * final (egg) waypoint, and swims inwards. Measures the cost of maximum
 * arrival density (orbit entry and absorption overflow).
 */
export function eggScenario(config: MatchConfig, seed: number): World {
  const world = createMatch(config, seed);
  const rng = createRng(seed ^ 0x85ebca6b);
  const a = world.arena;
  const r = config.racer.radius;
  const last = a.lanes[0][LANE_CHANNEL].length - 1;
  const r0 = a.arrivalRadius + 40;
  const r1 = a.arrivalRadius + 700;
  for (let i = 0; i < world.perTeam; i++) {
    let x = 0;
    let y = 0;
    for (let k = 0; k < 1000; k++) {
      // Uniform in the annulus by rejection from its bounding box.
      x = a.eggX + range(rng, -r1, r1);
      y = a.eggY + range(rng, -r1, r1);
      const d2 = (x - a.eggX) ** 2 + (y - a.eggY) ** 2;
      if (d2 >= r0 * r0 && d2 <= r1 * r1 && isClear(a, x, y, r)) break;
    }
    placeUnit(world, i, x, y, a.eggX - x, a.eggY - y, LANE_CHANNEL, last);
  }
  mirrorPlacements(world);
  return world;
}

/**
 * Dense, perfectly interleaved mixed-team block centred on (cx, cy): a
 * symmetric lattice where Blue takes the "even" checkerboard cells and each
 * Red partner lands on the mirrored (odd) cell. Requires
 * perTeam = halfCols * rows. All units take the channel lane.
 */
export function mixedBlock(
  config: MatchConfig,
  seed: number,
  halfCols: number,
  rows: number,
  spacing: number,
  cx: number,
  cy: number,
): World {
  if (config.perTeam !== halfCols * rows) {
    throw new Error(`mixedBlock needs perTeam = ${halfCols * rows}`);
  }
  const world = createMatch(config, seed);
  const mouth = world.arena.lanes[0][LANE_CHANNEL][0];
  let i = 0;
  for (let row = 0; row < rows; row++) {
    for (let c = -halfCols; c < halfCols; c++) {
      if ((((c + row) % 2) + 2) % 2 !== 0) continue;
      const x = cx + (c + 0.5) * spacing;
      const y = cy + (row - rows / 2 + 0.5) * spacing;
      if (!isClear(world.arena, x, y, config.racer.radius)) {
        throw new Error(`mixedBlock cell (${x}, ${y}) is not clear`);
      }
      placeUnit(world, i++, x, y, mouth.x - x, mouth.y - y, LANE_CHANNEL, 0);
    }
  }
  mirrorPlacements(world);
  return world;
}

/**
 * Sustained orbit: the egg scenario advanced until every orbit band is full
 * (or `maxTicks`), so measurement covers fully occupied bands plus the
 * remaining incoming swimmers and absorption.
 */
export function orbitScenario(config: MatchConfig, seed: number, maxTicks = 600): World {
  const world = eggScenario(config, seed);
  let full = 0;
  for (let b = 0; b < world.bandCapacity.length; b++) full += 2 * world.bandCapacity[b];
  for (let t = 0; t < maxTicks; t++) {
    if (world.stats.orbiting[0] + world.stats.orbiting[1] >= full) break;
    step(world);
  }
  return world;
}

export function buildScenario(name: ScenarioName, config: MatchConfig, seed: number): World {
  if (name === 'bottleneck') return bottleneckScenario(config, seed);
  if (name === 'egg') return eggScenario(config, seed);
  if (name === 'orbit') return orbitScenario(config, seed);
  return createMatch(config, seed);
}
