/**
 * Advances the world by exactly one fixed tick (1 / SIM.tickRate seconds).
 * Order: snapshot previous state -> rebuild grid -> pass 1 steering ->
 * pass 2 integration and constraints -> orbit update -> tick++ -> arrivals.
 * Pure function of the world state: no wall-clock time, no frame rate.
 * (Phase 1C adds the commands parameter.)
 */
import { processArrivals, updateOrbits } from './arrival';
import { rebuildGrid } from './grid';
import { integrate } from './integrate';
import { computeSteering } from './steering';
import type { World } from './world';

export function step(world: World): void {
  world.prevX.set(world.posX);
  world.prevY.set(world.posY);
  world.prevHeadX.set(world.headX);
  world.prevHeadY.set(world.headY);
  world.stats.candidatesChecked = 0;
  world.stats.neighborsAccepted = 0;
  world.stats.collisionFallbacks = 0;

  rebuildGrid(world);
  computeSteering(world);
  integrate(world);
  updateOrbits(world);
  world.tick++;
  processArrivals(world);
}
