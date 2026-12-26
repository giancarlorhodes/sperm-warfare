/**
 * Advances the world by exactly one fixed tick (1 / SIM.tickRate seconds).
 * Order: apply this tick's commands -> snapshot previous state -> rebuild grid
 * -> pass 1 steering -> pass 2 integration and constraints -> order completion
 * -> then, by match rules:
 *   demo:        orbit update -> tick++ -> demonstration arrivals
 *   competitive: tick++ -> membrane contact / victory
 * Pure function of the world state and commands: no wall-clock time, no frame
 * rate. After a competitive result, step() does nothing.
 */
import { processArrivals, updateOrbits } from './arrival';
import { applyCommands, NO_COMMANDS, type Command } from './commands';
import { rebuildGrid } from './grid';
import { integrate } from './integrate';
import { updateOrders } from './orders';
import { computeSteering } from './steering';
import { checkVictory } from './victory';
import { RESULT_NONE, type World } from './world';

export function step(world: World, commands: readonly Command[] = NO_COMMANDS): void {
  if (world.match.result !== RESULT_NONE) return;
  if (commands.length > 0) applyCommands(world, commands);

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
  updateOrders(world);
  if (world.config.rules.arrival === 'demo') {
    updateOrbits(world);
    world.tick++;
    processArrivals(world);
  } else {
    world.tick++;
    checkVictory(world);
  }
}
