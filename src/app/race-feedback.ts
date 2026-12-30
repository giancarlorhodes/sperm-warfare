/**
 * Race feedback for the player (read-only derived display data; never
 * mutates the world and never influences the simulation).
 *
 * - Nearest to egg: per team, the swimmer that could win (the simulation's
 *   own isEligibleRacer: an alive, swimming Racer, never a Blocker, a morphing
 *   unit or a contact-blocked unit) with the smallest
 *   straight-line distance to touching the egg membrane, i.e. to the same
 *   circle (membraneRadius + racer.radius) the victory rule uses. Ties go to
 *   the lower ID. This is exactly what it says: tissue can make the actual
 *   swim longer, so "nearest" is not "leading" or "winning".
 * - Move group centroids: the mean position of each player group's members
 *   still following its Move order (for the order line to the destination).
 *
 * update() recomputes at most once per simulation tick, so paused or repeated
 * frames cost nothing. Each recomputation scans the whole capacity once per
 * team for the nearest swimmer (TEAM_COUNT = 2 passes), plus one more pass for
 * the group centroids only while the player team has active Move orders: at
 * most 3 O(capacity) passes per tick, over typed arrays, with no allocation.
 */
import { isEligibleRacer, ORDER_MOVE, TEAM_COUNT, type World } from '../sim';

/** Straight-line distance from unit i to touching the membrane (0 when touching). */
export function membraneDistance(world: World, i: number): number {
  const a = world.arena;
  const d = Math.hypot(world.posX[i] - a.eggX, world.posY[i] - a.eggY);
  return Math.max(0, d - (a.membraneRadius + world.config.racer.radius));
}

/** Eligible Racer of `team` nearest to touching the membrane, or -1 if there is none. */
export function nearestToMembrane(world: World, team: number): number {
  const a = world.arena;
  const { posX, posY } = world;
  let best = -1;
  let bestD2 = Infinity;
  for (let i = 0; i < world.capacity; i++) {
    if (world.team[i] !== team || !isEligibleRacer(world, i)) continue;
    const dx = posX[i] - a.eggX;
    const dy = posY[i] - a.eggY;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = i;
    }
  }
  return best;
}

export class RaceFeedback {
  /** Nearest swimmer per team (-1 when none). */
  readonly nearest = new Int32Array(TEAM_COUNT).fill(-1);
  /** Its distance to touching the membrane (world units). */
  readonly distance = new Float64Array(TEAM_COUNT);
  /** Per command group: members still under its Move order, and their mean position. */
  readonly groupCount: Int32Array;
  readonly groupX: Float64Array;
  readonly groupY: Float64Array;
  /** World tick of the last update (-1: never), and a change counter for renderers. */
  tick = -1;
  version = 0;

  constructor(maxGroups: number) {
    this.groupCount = new Int32Array(maxGroups);
    this.groupX = new Float64Array(maxGroups);
    this.groupY = new Float64Array(maxGroups);
  }

  /** Recomputes if the world advanced (or was reset) since the last call. */
  update(world: World, playerTeam: number): void {
    if (world.tick === this.tick) return;
    this.tick = world.tick;
    this.version++;
    for (let t = 0; t < TEAM_COUNT; t++) {
      const i = nearestToMembrane(world, t);
      this.nearest[t] = i;
      this.distance[t] = i >= 0 ? membraneDistance(world, i) : 0;
    }
    this.groupCount.fill(0);
    if (world.orders.activeMoves[playerTeam] === 0) return;
    this.groupX.fill(0);
    this.groupY.fill(0);
    const o = world.orders;
    for (let i = 0; i < world.capacity; i++) {
      if (o.order[i] !== ORDER_MOVE || world.team[i] !== playerTeam) continue;
      const g = o.group[i];
      if (g < 0 || g >= this.groupCount.length) continue;
      this.groupCount[g]++;
      this.groupX[g] += world.posX[i];
      this.groupY[g] += world.posY[i];
    }
    for (let g = 0; g < this.groupCount.length; g++) {
      const n = this.groupCount[g];
      if (n > 0) {
        this.groupX[g] /= n;
        this.groupY[g] /= n;
      }
    }
  }

  /** Forget the last update (restart or new world). */
  reset(): void {
    this.tick = -1;
    this.nearest.fill(-1);
    this.distance.fill(0);
    this.groupCount.fill(0);
    this.version++;
  }
}
