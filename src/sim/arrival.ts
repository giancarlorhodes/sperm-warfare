/**
 * Interim egg arrival (Phase 1B.2): a swimming racer that comes within
 * arena.arrivalRadius of the egg centre is ABSORBED: removed from movement
 * and the grid, still counted as arrived. Phase 1B.4 adds orbit bands, with
 * absorption only for overflow. Not a victory condition.
 */
import { LANE_COUNT } from '../config/arena';
import { STATE_ABSORBED, STATE_SWIMMING, type World } from './world';

export function processArrivals(world: World): void {
  const { arena, posX, posY, state, alive, speed, stats } = world;
  const r2 = arena.arrivalRadius * arena.arrivalRadius;
  for (let i = 0; i < world.capacity; i++) {
    if (alive[i] === 0 || state[i] !== STATE_SWIMMING) continue;
    const dx = posX[i] - arena.eggX;
    const dy = posY[i] - arena.eggY;
    if (dx * dx + dy * dy > r2) continue;
    state[i] = STATE_ABSORBED;
    speed[i] = 0;
    const slot = world.team[i] * LANE_COUNT + world.lane[i];
    stats.arrived[slot]++;
    stats.arrivalTickSum[slot] += world.tick;
    if (stats.firstArrivalTick[slot] < 0) stats.firstArrivalTick[slot] = world.tick;
    stats.lastArrivalTick[slot] = world.tick;
  }
}

/** Total arrived units for a team (all lanes). */
export function arrivedCount(world: World, team: number): number {
  let n = 0;
  for (let lane = 0; lane < LANE_COUNT; lane++) n += world.stats.arrived[team * LANE_COUNT + lane];
  return n;
}
