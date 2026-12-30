/**
 * Advances the world by exactly one fixed tick (1 / SIM.tickRate seconds).
 * Order: apply this tick's commands -> snapshot previous state -> rebuild grid
 * -> Blocker influence pre-pass -> pass 1 steering -> pass 2 integration and
 * constraints -> Blocker contact resolution -> order completion (and Hold
 * expiry) -> morph progress (rolled-back units resolved last, against the
 * final bodies) -> emergency passage / enclosure episodes on the final
 * geometry of the step (sim/emergency.ts) -> then, by match rules:
 *   demo:        orbit update -> tick++ -> demonstration arrivals
 *   competitive: tick++ -> membrane contact / victory
 * Pure function of the world state and commands: no wall-clock time, no frame
 * rate. After a competitive result, step() does nothing. The role passes
 * (sim/contacts.ts, sim/roles.ts) do nothing while no unit is a Blocker or
 * morphing.
 */
import { processArrivals, updateOrbits } from './arrival';
import { applyCommands, NO_COMMANDS, type Command } from './commands';
import { computeBlockerInfluence, resolveContacts, resolveRolledBack } from './contacts';
import { updateEmergency } from './emergency';
import { rebuildGrid } from './grid';
import { integrate } from './integrate';
import { finishOrder, resumeAutonomy, updateOrders } from './orders';
import { updateMorphs } from './roles';
import { computeSteering } from './steering';
import { checkVictory } from './victory';
import { ORDER_HOLD, ORDER_NONE, OUTCOME_CANCELLED, RESULT_NONE, type World } from './world';

/**
 * A rolled-back unit is resolved as a Racer in the same step (safe rollback),
 * after every growth and completion of the step (updateMorphs pass 3), and an
 * autonomous one rejoins the race (no allocation per tick).
 */
function onRollback(world: World, i: number): void {
  resolveRolledBack(world, i);
  const o = world.orders;
  if (o.paired[i] === 1 && o.order[i] === ORDER_HOLD) {
    // F1 (A.1.3 Stage 5): the Hold accepted together with this failed Morph
    // ends through the ordinary order lifecycle (detach: one cooldown, counts,
    // `paired` cleared; then resumeAutonomy): the failed unit races again.
    // Independent Holds and every other order are left untouched.
    finishOrder(world, i, OUTCOME_CANCELLED);
  } else if (o.order[i] === ORDER_NONE) resumeAutonomy(world, i);
}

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
  computeBlockerInfluence(world);
  computeSteering(world);
  integrate(world);
  resolveContacts(world);
  updateOrders(world);
  updateMorphs(world, onRollback);
  updateEmergency(world);
  if (world.config.rules.arrival === 'demo') {
    updateOrbits(world);
    world.tick++;
    processArrivals(world);
  } else {
    world.tick++;
    checkVictory(world);
  }
}
