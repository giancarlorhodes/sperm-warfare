/**
 * Competitive victory (player match only; Phase 1C.1). Separate from the
 * demonstration arrival zone (arrival.ts), which is never consulted here.
 *
 * CONTACT: a living, swimming racer touches the egg when its body circle
 * touches the membrane circle at any point of its movement this tick: the
 * segment from its previous position to its current position (both are valid
 * post-collision positions) comes within membraneRadius + racer.radius of the
 * egg centre. The sweep means a grazing pass cannot be missed between ticks;
 * a unit already inside counts on the first tick processed. The zone around
 * the egg is open water (tested), so no counted segment can pass through tissue.
 *
 * All contacts of the tick are counted before deciding: Blue only = Blue wins,
 * Red only = Red wins, both = draw. Other draws: no living swimming racers on
 * either team, or the time limit. Once decided, step() does nothing.
 */
import { TEAM_BLUE, TEAM_RED } from './arena';
import {
  REASON_CONTACT,
  REASON_NO_RACERS,
  REASON_TIME_LIMIT,
  RESULT_BLUE,
  RESULT_DRAW,
  RESULT_NONE,
  RESULT_RED,
  STATE_SWIMMING,
  type World,
} from './world';

/** True if the segment (ax,ay)-(bx,by) comes within r of (cx,cy). */
export function segmentTouchesCircle(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  r: number,
): boolean {
  const ex = bx - ax;
  const ey = by - ay;
  const len2 = ex * ex + ey * ey;
  let t = len2 > 0 ? ((cx - ax) * ex + (cy - ay) * ey) / len2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const px = ax + t * ex - cx;
  const py = ay + t * ey - cy;
  return px * px + py * py <= r * r;
}

/** Contact radius for the competitive rule: membrane plus body radius. */
export function contactRadius(world: World): number {
  return world.arena.membraneRadius + world.config.racer.radius;
}

/** Decides the match result for the tick just completed (call after world.tick++). */
export function checkVictory(world: World): void {
  const m = world.match;
  if (m.result !== RESULT_NONE) return;
  const { posX, posY, prevX, prevY, alive, state, team } = world;
  const { eggX, eggY } = world.arena;
  const r = contactRadius(world);
  m.contacts.fill(0);
  m.contactUnit.fill(-1);
  let swimming0 = 0;
  let swimming1 = 0;
  for (let i = 0; i < world.capacity; i++) {
    if (alive[i] === 0 || state[i] !== STATE_SWIMMING) continue;
    const t = team[i];
    if (t === TEAM_BLUE) swimming0++;
    else swimming1++;
    if (segmentTouchesCircle(prevX[i], prevY[i], posX[i], posY[i], eggX, eggY, r)) {
      m.contacts[t]++;
      if (m.contactUnit[t] < 0) m.contactUnit[t] = i;
    }
  }
  const blue = m.contacts[TEAM_BLUE] > 0;
  const red = m.contacts[TEAM_RED] > 0;
  if (blue || red) {
    m.result = blue && red ? RESULT_DRAW : blue ? RESULT_BLUE : RESULT_RED;
    m.reason = REASON_CONTACT;
  } else if (swimming0 === 0 && swimming1 === 0) {
    m.result = RESULT_DRAW;
    m.reason = REASON_NO_RACERS;
  } else if (world.tick >= world.config.rules.timeLimitSeconds * world.config.sim.tickRate) {
    m.result = RESULT_DRAW;
    m.reason = REASON_TIME_LIMIT;
  } else return;
  m.resultTick = world.tick;
}
