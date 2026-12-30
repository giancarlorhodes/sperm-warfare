/**
 * Pass 2 of the two-pass update: turn, accelerate and move every swimming
 * unit using the desires computed in pass 1, then enforce hard constraints.
 *
 * Constraints (clearance invariant): a unit's centre stays at least
 * circleR + unitRadius from every obstacle circle and inside the walls inset
 * by unitRadius. Push-out runs up to SIM.collisionIterations passes; if the
 * unit is still not clear, it returns to its last valid position (prevX/prevY,
 * valid by induction) and stats.collisionFallbacks is incremented, so a unit
 * can never be left inside geometry silently.
 */
import { isClear, TEAM_RED, type Arena } from './arena';
import { projectFromKeepOut } from './roles';
import { STATE_SWIMMING, type World } from './world';

/** Extra distance added when pushing a unit out of an obstacle, to avoid re-touching. */
const PUSH_EPSILON = 1e-3;

/**
 * Projects (x, y) out of walls and obstacles. Writes the result to out and
 * returns true if the final position is clear.
 */
export function resolveCollisions(
  arena: Arena,
  x: number,
  y: number,
  r: number,
  fallbackDirX: number,
  fallbackDirY: number,
  iterations: number,
  out: Float64Array,
): boolean {
  const ox = arena.obstacleX;
  const oy = arena.obstacleY;
  const or = arena.obstacleR;
  for (let it = 0; it < iterations; it++) {
    if (x < r) x = r;
    else if (x > arena.width - r) x = arena.width - r;
    if (y < r) y = r;
    else if (y > arena.height - r) y = arena.height - r;
    const k = firstOverlap(ox, oy, or, x, y, r, -1);
    if (k < 0) break;
    // Project radially out of circle k.
    const bx = x;
    const by = y;
    const dx = x - ox[k];
    const dy = y - oy[k];
    const d = Math.sqrt(dx * dx + dy * dy);
    const rk = or[k] + r + PUSH_EPSILON;
    const nx = d > 1e-9 ? dx / d : fallbackDirX;
    const ny = d > 1e-9 ? dy / d : fallbackDirY;
    x = ox[k] + nx * rk;
    y = oy[k] + ny * rk;
    // Crease: if that landed inside a second circle m, jump straight to the
    // nearer intersection of the two expanded circles (the crease corner).
    // Alternating radial projections converge slowly in sharp creases.
    const m = firstOverlap(ox, oy, or, x, y, r, k);
    if (
      m >= 0 &&
      creaseCorner(ox[k], oy[k], rk, ox[m], oy[m], or[m] + r + PUSH_EPSILON, bx, by, out)
    ) {
      x = out[0];
      y = out[1];
    }
  }
  out[0] = x;
  out[1] = y;
  return isClear(arena, x, y, r);
}

/** Index of the first obstacle circle overlapped by a unit at (x, y), skipping `skip`; -1 if none. */
function firstOverlap(
  ox: Float64Array,
  oy: Float64Array,
  or: Float64Array,
  x: number,
  y: number,
  r: number,
  skip: number,
): number {
  for (let k = 0; k < ox.length; k++) {
    if (k === skip) continue;
    const dx = x - ox[k];
    const dy = y - oy[k];
    const min = or[k] + r;
    if (dx * dx + dy * dy < min * min) return k;
  }
  return -1;
}

/**
 * Intersection of circles (ax, ay, ra) and (bx, by, rb) nearest to (px, py),
 * written to out. Returns false if the circles do not intersect.
 */
function creaseCorner(
  ax: number,
  ay: number,
  ra: number,
  bx: number,
  by: number,
  rb: number,
  px: number,
  py: number,
  out: Float64Array,
): boolean {
  const ex = bx - ax;
  const ey = by - ay;
  const d2 = ex * ex + ey * ey;
  const d = Math.sqrt(d2);
  if (d < 1e-9 || d > ra + rb || d < Math.abs(ra - rb)) return false;
  const a = (ra * ra - rb * rb + d2) / (2 * d);
  const h = Math.sqrt(Math.max(0, ra * ra - a * a));
  const ux = ex / d;
  const uy = ey / d;
  const mx = ax + ux * a;
  const my = ay + uy * a;
  const x1 = mx - uy * h;
  const y1 = my + ux * h;
  const x2 = mx + uy * h;
  const y2 = my - ux * h;
  const first = (x1 - px) ** 2 + (y1 - py) ** 2 <= (x2 - px) ** 2 + (y2 - py) ** 2;
  out[0] = first ? x1 : x2;
  out[1] = first ? y1 : y2;
  return true;
}

const scratch = new Float64Array(2);
const keep = new Float64Array(2);

export function integrate(world: World): void {
  const racer = world.config.racer;
  const dt = 1 / world.config.sim.tickRate;
  const accelStep = racer.accel * dt;
  const decelStep = racer.decel * dt;
  const racerR = racer.radius;
  const radius = world.roles.radius;
  const bodies = world.roles.bodies > 0;
  const iterations = world.config.sim.collisionIterations;
  const { posX, posY, prevX, prevY, headX, headY, speed, desX, desY, desSpeed } = world;
  const { pushX, pushY, turnC, turnS, state, alive, team } = world;

  for (let i = 0; i < world.capacity; i++) {
    if (alive[i] === 0 || state[i] !== STATE_SWIMMING) continue;
    const r = bodies ? radius[i] : racerR;

    // --- Turn toward the desired direction by at most the per-tick turn angle.
    let hx = headX[i];
    let hy = headY[i];
    const dx = desX[i];
    const dy = desY[i];
    const dot = hx * dx + hy * dy;
    if (dot >= turnC[i]) {
      hx = dx;
      hy = dy;
    } else {
      const cross = hx * dy - hy * dx;
      // Exactly opposite: turn deterministically, mirrored for Red.
      const sign = cross > 0 ? 1 : cross < 0 ? -1 : team[i] === TEAM_RED ? -1 : 1;
      const c = turnC[i];
      const s = turnS[i] * sign;
      const nx = hx * c - hy * s;
      const ny = hx * s + hy * c;
      hx = nx;
      hy = ny;
    }
    const hl = Math.sqrt(hx * hx + hy * hy);
    hx /= hl;
    hy /= hl;
    headX[i] = hx;
    headY[i] = hy;

    // --- Smooth acceleration and deceleration.
    let v = speed[i];
    const target = desSpeed[i];
    v = v < target ? Math.min(target, v + accelStep) : Math.max(target, v - decelStep);
    speed[i] = v;

    // --- Move along the heading (no sideways sliding), plus bounded overlap push.
    const nx = posX[i] + hx * v * dt + pushX[i];
    const ny = posY[i] + hy * v * dt + pushY[i];

    // --- Hard constraints with bounded push-out and last-valid fallback.
    if (resolveCollisions(world.arena, nx, ny, r, -hx, -hy, iterations, scratch)) {
      if (bodies && world.roles.body[i] === 1) {
        // Specialist bodies: the egg keep-out ring is a hard constraint too
        // (bounded radial projection; otherwise the last valid position).
        const moved = projectFromKeepOut(world, scratch[0], scratch[1], r, keep);
        if (moved > 0) {
          if (moved <= r && isClear(world.arena, keep[0], keep[1], r)) {
            world.roles.keepOutProjections++;
            posX[i] = keep[0];
            posY[i] = keep[1];
          } else {
            world.roles.keepOutFallbacks++;
            posX[i] = prevX[i];
            posY[i] = prevY[i];
          }
          continue;
        }
      }
      posX[i] = scratch[0];
      posY[i] = scratch[1];
    } else {
      posX[i] = prevX[i];
      posY[i] = prevY[i];
      world.stats.collisionFallbacks++;
      world.stats.totalCollisionFallbacks++;
    }
  }
}
