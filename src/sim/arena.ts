/**
 * Derived arena geometry: mirrors the Blue half from config into both teams
 * and provides clearance queries. Built once per match; never allocated in a tick.
 */
import { LANE_COUNT, type ARENA, type RectDef, type WaypointDef } from '../config/arena';
import { ARRIVAL, type ArrivalConfig } from '../config/arrival';

export const TEAM_BLUE = 0;
export const TEAM_RED = 1;
export const TEAM_COUNT = 2;

export interface Waypoint {
  readonly x: number;
  readonly y: number;
  readonly halfWidth: number;
  /**
   * Unit direction of the lane segment arriving at this waypoint (from the
   * previous waypoint, or from the spawn centre for the first one). Used for
   * the lateral slot (perpendicular) and the "passed the waypoint" plane test.
   */
  readonly dirX: number;
  readonly dirY: number;
}

export interface Arena {
  readonly width: number;
  readonly height: number;
  readonly eggX: number;
  readonly eggY: number;
  readonly eggRadius: number;
  readonly membraneRadius: number;
  /** All obstacle circles (left lobe then mirrored right lobe), as flat arrays for hot loops. */
  readonly obstacleX: Float64Array;
  readonly obstacleY: Float64Array;
  readonly obstacleR: Float64Array;
  /** Index range of each lobe in the obstacle arrays: [start, end). */
  readonly lobes: readonly (readonly [number, number])[];
  /** Bounding box of each lobe: [minX, minY, maxX, maxY] (for cheap culling). */
  readonly lobeBounds: readonly (readonly [number, number, number, number])[];
  /**
   * Outer edge of the demonstration arrival zone around the egg centre:
   * membraneRadius + orbitBands * bandSpacing. Not a victory radius.
   */
  readonly arrivalRadius: number;
  /** Centre-line radius of each orbit band, innermost first. */
  readonly bandRadius: Float64Array;
  /** lanes[team][lane] = waypoints, ending at the egg centre. */
  readonly lanes: readonly (readonly (readonly Waypoint[])[])[];
  /**
   * laneSuffix[team][lane][w] = route length from waypoint w to the egg along
   * the lane (0 for the final waypoint). Used to rejoin a lane from anywhere.
   */
  readonly laneSuffix: readonly (readonly Float64Array[])[];
  readonly spawn: readonly RectDef[];
}

type ArenaConfig = typeof ARENA;

/** Mirror x about the arena's vertical centre line. */
export function mirrorX(width: number, x: number): number {
  return width - x;
}

export function buildArena(cfg: ArenaConfig, arrival: ArrivalConfig = ARRIVAL): Arena {
  const w = cfg.width;
  const lobe = cfg.leftLobe;
  const n = lobe.length;
  const obstacleX = new Float64Array(n * 2);
  const obstacleY = new Float64Array(n * 2);
  const obstacleR = new Float64Array(n * 2);
  for (let i = 0; i < n; i++) {
    const c = lobe[i];
    obstacleX[i] = c.x;
    obstacleY[i] = c.y;
    obstacleR[i] = c.r;
    obstacleX[n + i] = mirrorX(w, c.x);
    obstacleY[n + i] = c.y;
    obstacleR[n + i] = c.r;
  }

  const s = cfg.blueSpawn;
  const redSpawn: RectDef = { x0: mirrorX(w, s.x1), y0: s.y0, x1: mirrorX(w, s.x0), y1: s.y1 };

  const toLane = (wps: readonly WaypointDef[], spawn: RectDef, mirror: boolean): Waypoint[] => {
    const pts = [
      ...wps.map((p) => ({ x: mirror ? mirrorX(w, p.x) : p.x, y: p.y, halfWidth: p.halfWidth })),
      { x: cfg.egg.x, y: cfg.egg.y, halfWidth: 0 },
    ];
    let px = (spawn.x0 + spawn.x1) / 2;
    let py = (spawn.y0 + spawn.y1) / 2;
    return pts.map((p) => {
      const dx = p.x - px;
      const dy = p.y - py;
      const len = Math.sqrt(dx * dx + dy * dy) || 1;
      px = p.x;
      py = p.y;
      return { ...p, dirX: dx / len, dirY: dy / len };
    });
  };
  const blue: Waypoint[][] = [];
  const red: Waypoint[][] = [];
  for (let lane = 0; lane < LANE_COUNT; lane++) {
    const wps = cfg.blueLanes[lane];
    blue.push(toLane(wps, s, false));
    red.push(toLane(wps, redSpawn, true));
  }

  const suffix = (lane: readonly Waypoint[]): Float64Array => {
    const out = new Float64Array(lane.length);
    for (let k = lane.length - 2; k >= 0; k--) {
      out[k] = out[k + 1] + Math.hypot(lane[k + 1].x - lane[k].x, lane[k + 1].y - lane[k].y);
    }
    return out;
  };

  const bandRadius = new Float64Array(arrival.orbitBands);
  for (let b = 0; b < arrival.orbitBands; b++) {
    bandRadius[b] = cfg.egg.membraneRadius + (b + 0.5) * arrival.bandSpacing;
  }

  const bounds = (start: number, end: number): [number, number, number, number] => {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (let i = start; i < end; i++) {
      x0 = Math.min(x0, obstacleX[i] - obstacleR[i]);
      y0 = Math.min(y0, obstacleY[i] - obstacleR[i]);
      x1 = Math.max(x1, obstacleX[i] + obstacleR[i]);
      y1 = Math.max(y1, obstacleY[i] + obstacleR[i]);
    }
    return [x0, y0, x1, y1];
  };

  return {
    width: w,
    height: cfg.height,
    eggX: cfg.egg.x,
    eggY: cfg.egg.y,
    eggRadius: cfg.egg.radius,
    membraneRadius: cfg.egg.membraneRadius,
    obstacleX,
    obstacleY,
    obstacleR,
    lobes: [
      [0, n],
      [n, 2 * n],
    ],
    lobeBounds: [bounds(0, n), bounds(n, 2 * n)],
    arrivalRadius: cfg.egg.membraneRadius + arrival.orbitBands * arrival.bandSpacing,
    bandRadius,
    lanes: [blue, red],
    laneSuffix: [blue.map(suffix), red.map(suffix)],
    spawn: [s, redSpawn],
  };
}

/**
 * Signed clearance from point (x, y) to the nearest obstacle surface:
 * negative inside an obstacle. Walls are not included.
 */
export function obstacleClearance(arena: Arena, x: number, y: number): number {
  let best = Infinity;
  const ox = arena.obstacleX;
  const oy = arena.obstacleY;
  const or = arena.obstacleR;
  for (let i = 0; i < ox.length; i++) {
    const dx = x - ox[i];
    const dy = y - oy[i];
    const d = Math.sqrt(dx * dx + dy * dy) - or[i];
    if (d < best) best = d;
  }
  return best;
}

/**
 * True if a circle of radius r at (x, y) lies fully inside the arena walls
 * and does not overlap any obstacle circle.
 */
export function isClear(arena: Arena, x: number, y: number, r: number): boolean {
  if (x < r || y < r || x > arena.width - r || y > arena.height - r) return false;
  const ox = arena.obstacleX;
  const oy = arena.obstacleY;
  const or = arena.obstacleR;
  for (let i = 0; i < ox.length; i++) {
    const dx = x - ox[i];
    const dy = y - oy[i];
    const min = or[i] + r;
    if (dx * dx + dy * dy < min * min) return false;
  }
  return true;
}

/** Length of a polyline from (x, y) through the given waypoints. */
export function routeLength(x: number, y: number, waypoints: readonly Waypoint[]): number {
  let len = 0;
  let px = x;
  let py = y;
  for (const wp of waypoints) {
    len += Math.hypot(wp.x - px, wp.y - py);
    px = wp.x;
    py = wp.y;
  }
  return len;
}

/**
 * Minimum clearance between the segment (ax,ay)-(bx,by) and any obstacle
 * surface (negative if the segment passes through an obstacle).
 */
export function segmentClearance(
  arena: Arena,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  let best = Infinity;
  const ex = bx - ax;
  const ey = by - ay;
  const len2 = ex * ex + ey * ey;
  for (let i = 0; i < arena.obstacleX.length; i++) {
    const cx = arena.obstacleX[i];
    const cy = arena.obstacleY[i];
    let t = len2 > 0 ? ((cx - ax) * ex + (cy - ay) * ey) / len2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = ax + t * ex - cx;
    const py = ay + t * ey - cy;
    const d = Math.sqrt(px * px + py * py) - arena.obstacleR[i];
    if (d < best) best = d;
  }
  return best;
}
