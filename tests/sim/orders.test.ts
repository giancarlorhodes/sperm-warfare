import { describe, expect, it } from 'vitest';
import { LANE_CHANNEL, LANE_FLANK } from '../../src/config/arena';
import { buildMatchConfig, MATCH_RULES } from '../../src/config';
import { MatchController } from '../../src/app/match-controller';
import {
  CMD_MOVE,
  CMD_RESUME,
  createMatch,
  destinationClearance,
  isClear,
  ORDER_MOVE,
  ORDER_NONE,
  OUTCOME_CANCELLED,
  OUTCOME_COMPLETED,
  OUTCOME_STUCK,
  OUTCOME_SUPERSEDED,
  OUTCOME_TIMEOUT,
  PROJECT_ADJUSTED,
  PROJECT_INVALID,
  PROJECT_OK,
  projectDestination,
  resetMatch,
  resumeAutonomy,
  RESULT_NONE,
  step,
  TEAM_BLUE,
  TEAM_RED,
  type Command,
  type World,
} from '../../src/sim';
import { placeUnit } from '../../bench/scenarios';
import { matchConfig, referenceCamera } from '../gameplay/helpers';

const config = buildMatchConfig('reference', 'scaled', { rules: MATCH_RULES, perTeam: 200 });

let seq = 0;
function move(world: World, ids: number[], x: number, y: number): Command {
  return {
    tick: world.tick,
    seq: ++seq,
    team: TEAM_BLUE,
    kind: CMD_MOVE,
    ids: Int32Array.from(ids),
    x,
    y,
  };
}
function resume(world: World, ids: number[]): Command {
  return {
    tick: world.tick,
    seq: ++seq,
    team: TEAM_BLUE,
    kind: CMD_RESUME,
    ids: Int32Array.from(ids),
    x: 0,
    y: 0,
  };
}

/** Order counters must equal a brute-force count (player Moves per team; all orders). */
function expectCounters(w: World): void {
  let all = 0;
  const moves = [0, 0];
  for (let i = 0; i < w.capacity; i++) {
    if (w.orders.order[i] !== ORDER_NONE) all++;
    if (w.orders.order[i] === ORDER_MOVE) moves[w.team[i]]++;
  }
  expect(w.orders.active).toBe(all);
  expect(Array.from(w.orders.activeMoves)).toEqual(moves);
}

const range = (a: number, b: number) => Array.from({ length: b - a }, (_, k) => a + k);

/**
 * Test isolation: every unit except `keep` is removed (alive = 0), so the race
 * cannot end while the ordered units are still moving.
 */
function isolate(w: World, keep: number[]): void {
  const set = new Set(keep);
  for (let i = 0; i < w.capacity; i++) if (!set.has(i)) w.alive[i] = 0;
}

/**
 * Steps until no unit of `ids` has an order (or the limit); returns ticks taken.
 * With `retire`, a unit is removed from the test (alive = 0) as soon as its
 * order ends, so units that resumed autonomy cannot win the race and freeze
 * the world while others are still under orders.
 */
function runOrders(w: World, ids: number[], limit: number, retire = false): number {
  for (let t = 0; t < limit; t++) {
    if (ids.every((i) => w.orders.order[i] !== ORDER_MOVE)) return t;
    step(w);
    if (retire) for (const i of ids) if (w.orders.order[i] !== ORDER_MOVE) w.alive[i] = 0;
  }
  return limit;
}

function finite(w: World): boolean {
  for (let i = 0; i < w.capacity; i++) {
    if (!Number.isFinite(w.posX[i]) || !Number.isFinite(w.posY[i]) || !Number.isFinite(w.speed[i]))
      return false;
  }
  return true;
}

describe('destination projection', () => {
  const w = createMatch(config, 1);
  const out = new Float64Array(2);
  const clearR = destinationClearance(w);

  it('keeps open-water points, pushes points out of tissue and walls, rejects non-finite', () => {
    expect(projectDestination(w.arena, clearR, 2000, 1500, out)).toBe(PROJECT_OK);
    expect(out[0]).toBe(2000);
    expect(projectDestination(w.arena, clearR, 1300, 1180, out)).toBe(PROJECT_ADJUSTED); // lobe centre
    expect(isClear(w.arena, out[0], out[1], clearR)).toBe(true);
    expect(projectDestination(w.arena, clearR, -50, 5000, out)).toBe(PROJECT_ADJUSTED);
    expect(isClear(w.arena, out[0], out[1], clearR)).toBe(true);
    expect(projectDestination(w.arena, clearR, NaN, 0, out)).toBe(PROJECT_INVALID);
  });

  it('projects every point of a coarse arena sweep into open water', () => {
    for (let y = 0; y <= 2400; y += 100) {
      for (let x = 0; x <= 4000; x += 100) {
        expect(projectDestination(w.arena, clearR, x, y, out)).not.toBe(PROJECT_INVALID);
        expect(isClear(w.arena, out[0], out[1], clearR)).toBe(true);
      }
    }
  });
});

describe('move orders (direct movement)', () => {
  it('gives every member a slot in open water, even when ordered into the narrow channel', () => {
    const w = createMatch(config, 2);
    const ids = range(0, 200);
    step(w, [move(w, ids, 2000, 1500)]);
    const clearR = destinationClearance(w);
    for (const i of ids) {
      expect(isClear(w.arena, w.orders.slotX[i], w.orders.slotY[i], clearR)).toBe(true);
    }
    // Slots are spread out (not one identical point).
    const xs = new Set(ids.map((i) => Math.round(w.orders.slotY[i])));
    expect(xs.size).toBeGreaterThan(20);
  });

  it('completes in open water without endless circling, then the units swim on', () => {
    const w = createMatch(config, 2);
    const ids = range(0, 40);
    isolate(w, ids);
    step(w, [move(w, ids, 1100, 2150)]);
    const t = runOrders(w, ids, 900);
    expect(t).toBeLessThan(600);
    expect(w.orders.outcomes[OUTCOME_COMPLETED]).toBe(40);
    expect(w.orders.active).toBe(0);
    expect(finite(w)).toBe(true);
  });

  it('a 200-unit order into the crowded channel ends for every unit (no trapping)', () => {
    const w = createMatch(config, 4);
    const ids = range(0, 200);
    isolate(w, ids);
    step(w, [move(w, ids, 2000, 1500)]);
    runOrders(w, ids, 31 * 30, true);
    // No player order is left (retired units may still hold an internal recovery move).
    expect(ids.every((i) => w.orders.order[i] !== ORDER_MOVE)).toBe(true);
    const o = w.orders.outcomes;
    expect(o[OUTCOME_COMPLETED] + o[OUTCOME_STUCK] + o[OUTCOME_TIMEOUT]).toBe(200);
    // Measured 114 completed / 86 stuck-recovered: the channel is narrower than
    // the formation, so the tail settles or recovers rather than waiting forever.
    expect(o[OUTCOME_COMPLETED]).toBeGreaterThanOrEqual(100);
    expect(o[OUTCOME_TIMEOUT]).toBe(0);
    expect(w.stats.totalCollisionFallbacks).toBe(0);
  });

  /** The 30 Cyan units furthest left in the spawn (they must go round tissue to reach the channel). */
  const leftUnits = (w: World): number[] =>
    range(0, w.perTeam)
      .filter((i) => w.posX[i] < 1100)
      .slice(0, 30);

  it('sliding round the lobe corner is progress, not "stuck" (no premature cancellation)', () => {
    const w = createMatch(config, 6);
    const ids = leftUnits(w);
    isolate(w, ids);
    step(w, [move(w, ids, 1950, 1800)]);
    runOrders(w, ids, 31 * 30, true);
    expect(w.orders.outcomes[OUTCOME_COMPLETED]).toBe(30);
    expect(w.orders.outcomes[OUTCOME_STUCK]).toBe(0);
  });

  it('a detour round the open flank completes', () => {
    const w = createMatch(config, 6);
    const ids = leftUnits(w);
    isolate(w, ids);
    step(w, [move(w, ids, 600, 900)]);
    runOrders(w, ids, 31 * 30, true);
    expect(w.orders.outcomes[OUTCOME_COMPLETED]).toBe(30);
  });

  it('known direct-move limitation: a straight line into a tissue crease ends STUCK and the units recover', () => {
    // From the far left of the spawn straight at the upper channel: the line
    // runs into the concave crease under the lobe. Direct movement cannot plan
    // around it (Checkpoint B adds graph routing), so stuck detection hands
    // the units back to autonomy. With no lane waypoint in sight from inside
    // the crease, resume first swims them out to a crease-mouth rim point.
    const w = createMatch(config, 6);
    const ids = leftUnits(w);
    isolate(w, ids);
    step(w, [move(w, ids, 2000, 1200)]);
    const ticks = runOrders(w, ids, 31 * 30);
    expect(ticks).toBeLessThan(31 * 30);
    expect(w.orders.outcomes[OUTCOME_STUCK]).toBe(30);
    expect(w.orders.recoveries).toBeGreaterThan(0);
    // Recovery moves are internal, not player orders: no extra outcomes.
    expect(w.orders.outcomes.reduce((a, b) => a + b, 0)).toBe(30);
    // After recovering they swim on autonomously and reach the egg.
    for (let t = 0; t < 2400 && w.match.result === RESULT_NONE; t++) step(w);
    expect(w.match.result).not.toBe(RESULT_NONE);
    expect(finite(w)).toBe(true);
  });

  it('builds recovery rim points that are clear of tissue and mirror-symmetric', () => {
    const w = createMatch(config, 1);
    const o = w.orders;
    const clear = w.config.racer.radius + w.config.orders.slotClearance;
    expect(o.rimCount).toBeGreaterThan(0);
    const keys = new Set<string>();
    for (let n = 0; n < o.rimCount; n++) {
      expect(isClear(w.arena, o.rimX[n], o.rimY[n], clear)).toBe(true);
      keys.add(`${Math.round(o.rimX[n])},${Math.round(o.rimY[n])}`);
    }
    for (let n = 0; n < o.rimCount; n++) {
      const mx = Math.round(w.arena.width - o.rimX[n]);
      const y = Math.round(o.rimY[n]);
      const found = [mx - 1, mx, mx + 1].some((x) => keys.has(`${x},${y}`));
      expect(found).toBe(true);
    }
  });

  it('times out an order that never completes', () => {
    const w = createMatch(
      buildMatchConfig('reference', 'scaled', { rules: MATCH_RULES, perTeam: 50 }),
      8,
    );
    const shortTimeout = { ...w.config.orders, orderTimeoutSeconds: 1 };
    (w as { config: typeof w.config }).config = { ...w.config, orders: shortTimeout };
    isolate(w, [0]);
    step(w, [move(w, [0], 3600, 300)]);
    for (let t = 0; t < 40; t++) step(w);
    expect(w.orders.outcomes[OUTCOME_TIMEOUT]).toBe(1);
  });
});

describe('resume autonomy from the current position', () => {
  it('a flank unit redirected into the channel continues on the channel lane to the egg', () => {
    const w = createMatch(config, 9);
    const flank = range(0, w.perTeam)
      .filter((i) => w.lane[i] === LANE_FLANK)
      .slice(0, 15);
    isolate(w, flank);
    step(w, [move(w, flank, 2000, 1600)]);
    runOrders(w, flank, 31 * 30);
    for (const i of flank) {
      expect(w.lane[i]).toBe(LANE_CHANNEL);
      expect(w.waypoint[i]).toBeGreaterThanOrEqual(1);
    }
    // They then swim up the channel (never back out to the flank).
    for (let t = 0; t < 120; t++) {
      step(w);
      for (const i of flank) expect(w.posX[i]).toBeGreaterThan(1850);
    }
  });

  it('picks a reachable forward waypoint from unusual places (no going back to the start)', () => {
    const w = createMatch(config, 10);
    const spots: [number, number][] = [
      [2000, 1300], // mid-channel
      [500, 400], // upper-left corner
      [250, 1500], // far flank
      [3000, 300], // upper right, beside the egg
      [1700, 300], // just left of the egg
    ];
    for (const [x, y] of spots) {
      placeUnit(w, 0, x, y, 0, -1, LANE_FLANK);
      resumeAutonomy(w, 0);
      const lane = w.arena.lanes[TEAM_BLUE][w.lane[0]];
      expect(w.waypoint[0]).toBeGreaterThan(0);
      expect(w.waypoint[0]).toBeLessThan(lane.length);
    }
  });
});

describe('completion is never premature (Codex 1C.1-A finding 1)', () => {
  it('Ctrl+A, Move to (1560, 1840): every COMPLETED is near the slot or past its plane', () => {
    // Production pipeline at the default population: the group settle radius
    // is ~266 wu here, which the old one-strike "settled" rule used as its
    // bound (completions up to 174 wu short of the slot, before its plane).
    const w = createMatch(matchConfig(), 20261221);
    const cam = referenceCamera();
    const c = new MatchController(w, cam);
    c.selectAll();
    c.move(cam.worldToScreenX(1560), cam.worldToScreenY(1840));
    const o = w.orders;
    const near = Math.max(w.config.orders.arriveTolerance, w.config.orders.settledTolerance);
    const was = new Uint8Array(w.capacity);
    const sx = new Float32Array(w.capacity);
    const sy = new Float32Array(w.capacity);
    const px = new Float32Array(w.capacity);
    const py = new Float32Array(w.capacity);
    let checked = 0;
    while (w.match.result === RESULT_NONE && w.tick < 3000) {
      for (let i = 0; i < w.capacity; i++) was[i] = o.order[i] === ORDER_MOVE ? 1 : 0;
      sx.set(o.slotX);
      sy.set(o.slotY);
      px.set(o.planeX);
      py.set(o.planeY);
      const ended = o.outcomes[OUTCOME_STUCK] + o.outcomes[OUTCOME_TIMEOUT];
      step(w, c.commandsForStep());
      // Units whose order ended this tick neither near the slot nor past its
      // plane must all be accounted for by STUCK / TIMEOUT, never COMPLETED.
      let far = 0;
      for (let i = 0; i < w.capacity; i++) {
        if (!was[i] || o.order[i] === ORDER_MOVE) continue;
        checked++;
        const dx = w.posX[i] - sx[i];
        const dy = w.posY[i] - sy[i];
        if (Math.hypot(dx, dy) > near && dx * px[i] + dy * py[i] <= 0) far++;
      }
      expect(far).toBeLessThanOrEqual(
        o.outcomes[OUTCOME_STUCK] + o.outcomes[OUTCOME_TIMEOUT] - ended,
      );
    }
    // Every order either ended (checked) or was still running at the result.
    expect(checked + w.orders.activeMoves[TEAM_BLUE]).toBe(1000);
    expect(o.outcomes[OUTCOME_COMPLETED]).toBeGreaterThan(900);
  });

  it('a stalled unit just outside settledTolerance is not completed', () => {
    const w = createMatch(config, 2);
    isolate(w, [0]);
    // Ordered towards a point it then cannot approach: pin it in place.
    step(w, [move(w, [0], w.posX[0] + 200, w.posY[0] - 200)]);
    const slotX = w.orders.slotX[0];
    const slotY = w.orders.slotY[0];
    const off = w.config.orders.settledTolerance + 4;
    const hx = w.orders.planeX[0];
    const hy = w.orders.planeY[0];
    for (
      let t = 0;
      t < 3 * w.config.orders.stuckWindowTicks + 2 && w.orders.order[0] === ORDER_MOVE;
      t++
    ) {
      // Hold it short of the slot, before the plane, facing the slot.
      placeUnit(w, 0, slotX - hx * off, slotY - hy * off, hx, hy, 0);
      step(w);
    }
    expect(w.orders.outcomes[OUTCOME_COMPLETED]).toBe(0);
    expect(w.orders.outcomes[OUTCOME_STUCK]).toBe(1);
  });

  it('a stalled unit within settledTolerance completes (settled)', () => {
    const w = createMatch(config, 2);
    isolate(w, [0]);
    step(w, [move(w, [0], w.posX[0] + 200, w.posY[0] - 200)]);
    const slotX = w.orders.slotX[0];
    const slotY = w.orders.slotY[0];
    const off = w.config.orders.settledTolerance - 4;
    const hx = w.orders.planeX[0];
    const hy = w.orders.planeY[0];
    for (
      let t = 0;
      t < 3 * w.config.orders.stuckWindowTicks + 2 && w.orders.order[0] === ORDER_MOVE;
      t++
    ) {
      placeUnit(w, 0, slotX - hx * off, slotY - hy * off, hx, hy, 0);
      step(w);
    }
    expect(w.orders.outcomes[OUTCOME_COMPLETED]).toBe(1);
    expect(w.orders.outcomes[OUTCOME_STUCK]).toBe(0);
  });
});

describe('order accounting: player Moves vs internal recovery', () => {
  it('counts player Moves per team through supersession, cancellation and completion', () => {
    const w = createMatch(config, 4);
    const ids = range(0, 20);
    isolate(w, ids);
    step(w, [move(w, ids, 1950, 1800)]);
    expect(w.orders.activeMoves[TEAM_BLUE]).toBe(20);
    expect(w.orders.activeMoves[TEAM_RED]).toBe(0);
    expectCounters(w);
    step(w, [move(w, range(0, 5), 600, 900)]); // supersede 5: still 20 under orders
    expect(w.orders.outcomes[OUTCOME_SUPERSEDED]).toBe(5);
    expect(w.orders.activeMoves[TEAM_BLUE]).toBe(20);
    expectCounters(w);
    step(w, [resume(w, range(5, 8))]); // cancel 3
    expect(w.orders.outcomes[OUTCOME_CANCELLED]).toBe(3);
    expect(w.orders.activeMoves[TEAM_BLUE]).toBe(17);
    expectCounters(w);
    for (let t = 0; t < 31 * 30 && w.orders.activeMoves[TEAM_BLUE] > 0; t++) {
      step(w);
      expectCounters(w);
    }
    expect(w.orders.activeMoves[TEAM_BLUE]).toBe(0);
  });

  it('internal recovery moves are counted in active but never as player Moves', () => {
    const w = createMatch(config, 6);
    const ids = range(0, w.perTeam)
      .filter((i) => w.posX[i] < 1100)
      .slice(0, 30);
    isolate(w, ids);
    step(w, [move(w, ids, 2000, 1200)]); // the crease scenario (ends STUCK, then recovery)
    let sawRecovery = false;
    for (let t = 0; t < 2400 && w.match.result === RESULT_NONE; t++) {
      step(w);
      expectCounters(w);
      if (w.orders.active > w.orders.activeMoves[TEAM_BLUE]) sawRecovery = true;
    }
    expect(sawRecovery).toBe(true);
    expect(w.orders.recoveries).toBeGreaterThan(0);
    expect(w.orders.activeMoves[TEAM_BLUE]).toBe(0);
    expect(w.orders.outcomes[OUTCOME_STUCK]).toBe(30);
  });

  it('restart clears every counter', () => {
    const w = createMatch(config, 6);
    step(w, [move(w, range(0, 50), 2000, 1200)]);
    for (let t = 0; t < 200; t++) step(w);
    resetMatch(w, 6);
    expect(w.orders.active).toBe(0);
    expect(Array.from(w.orders.activeMoves)).toEqual([0, 0]);
    expect(w.orders.recoveries).toBe(0);
    expect(Array.from(w.orders.outcomes).every((n) => n === 0)).toBe(true);
    expectCounters(w);
  });
});
