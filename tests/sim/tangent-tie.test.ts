/**
 * A.1.3 Stage 5 (tie2): canonical slide-tangent side at near-ties.
 * Blocker contacts (contacts.ts) and obstacle avoidance (steering.ts) flip the
 * tangent when it disagrees with the heading / seek direction. When the
 * direction lies (almost) exactly along the normal, |dot| < TANGENT_TIE_EPSILON
 * and the side used to depend on rounding, so mirrored Cyan / Amber fixtures
 * could slide to the same world side. Now each team takes a fixed, mirrored
 * sense inside the interval (Cyan keeps t, Amber flips), and nothing changes
 * outside it. Positions are Float32, so mirror images agree to ~1e-3 wu, not
 * exactly (documented approximation).
 */
import { describe, expect, it } from 'vitest';
import { buildMatchConfig, MATCH_RULES, SIM_RULES, TANGENT_TIE_EPSILON } from '../../src/config';
import { LANE_CHANNEL } from '../../src/config/arena';
import {
  CMD_HOLD,
  CMD_MORPH,
  CMD_MOVE,
  createMatch,
  slideFlip,
  step,
  TEAM_BLUE,
  TEAM_RED,
  type World,
} from '../../src/sim';
import { placeUnit } from '../../bench/scenarios';

const MIRROR_TOL = 2e-3;
const TACTICAL = buildMatchConfig('tactical', 'scaled', { rules: MATCH_RULES });
const SEED = 20261221;

describe('slideFlip (unit)', () => {
  it('T1: near-ties take the team sense; outside the interval the sign decides', () => {
    expect(TANGENT_TIE_EPSILON).toBe(1e-6);
    for (const d of [0, -0, 0.5e-6, -0.5e-6, 0.999e-6, -0.999e-6]) {
      expect(slideFlip(d, TEAM_BLUE), `blue ${d}`).toBe(false);
      expect(slideFlip(d, TEAM_RED), `red ${d}`).toBe(true);
    }
    for (const d of [1e-6, 1.5e-6, 0.3, 1]) {
      expect(slideFlip(d, TEAM_BLUE)).toBe(false);
      expect(slideFlip(d, TEAM_RED)).toBe(false);
    }
    for (const d of [-1e-6, -1.5e-6, -0.3, -1]) {
      expect(slideFlip(d, TEAM_BLUE)).toBe(true);
      expect(slideFlip(d, TEAM_RED)).toBe(true);
    }
  });
});

type Off = readonly [number, number];
let seq = 0;
const cmd = (w: World, kind: 1 | 2 | 3 | 4, ids: readonly number[], team: number) => ({
  tick: w.tick,
  seq: ++seq,
  team,
  kind,
  ids: Int32Array.from(ids),
  x: 0,
  y: 0,
});

/**
 * Stage 4B/4C C5 contact fixture: Blockers (grown in open water, then placed
 * at offsets around (cx, cy)) and a Racer at the centre with the given heading,
 * everything held, 150 ticks. `mirror` builds the Amber mirror image
 * (x -> width - x) in a separate world. Returns the Racer path (Blue frame).
 */
function contactRun(
  cx: number,
  cy: number,
  offs: readonly Off[],
  head: Off,
  moving: boolean,
  mirror: boolean,
) {
  const w = createMatch(TACTICAL, SEED);
  const W = w.arena.width;
  const mx = (x: number) => (mirror ? W - x : x);
  const team = mirror ? TEAM_RED : TEAM_BLUE;
  const base = team === TEAM_BLUE ? 0 : w.perTeam;
  const ids = offs.map((_, k) => base + k);
  const u = base + offs.length;
  ids.forEach((i, k) => placeUnit(w, i, mx(400 + k * 30), 600, 0, -1, LANE_CHANNEL, 1));
  step(w, [cmd(w, CMD_MORPH, ids, team)]);
  for (let t = 0; t < 31; t++) step(w);
  ids.forEach((i, k) =>
    placeUnit(w, i, mx(cx + offs[k][0]), cy + offs[k][1], 0, -1, LANE_CHANNEL, 1),
  );
  placeUnit(w, u, mx(cx), cy, mirror ? -head[0] : head[0], head[1], LANE_CHANNEL, 1);
  if (moving) w.speed[u] = w.maxSpeed[u] * 0.8;
  step(w, [cmd(w, CMD_HOLD, ids, team), cmd(w, CMD_HOLD, [u], team)]);
  const xs: number[] = [];
  const ys: number[] = [];
  for (let n = 0; n < 150 && w.match.result === 0; n++) {
    step(w);
    xs.push(mirror ? W - w.posX[u] : w.posX[u]);
    ys.push(w.posY[u]);
  }
  return { xs, ys, x0: cx, y0: cy };
}

/** Largest position difference between a fixture and its mirror image, over the whole run. */
function mirrorGap(cx: number, cy: number, offs: readonly Off[], head: Off, moving = true) {
  const a = contactRun(cx, cy, offs, head, moving, false);
  const m = contactRun(cx, cy, offs, head, moving, true);
  expect(m.xs.length).toBe(a.xs.length);
  let gap = 0;
  for (let k = 0; k < a.xs.length; k++) {
    gap = Math.max(gap, Math.abs(a.xs[k] - m.xs[k]), Math.abs(a.ys[k] - m.ys[k]));
  }
  const moved = Math.hypot(a.xs[a.xs.length - 1] - a.x0, a.ys[a.ys.length - 1] - a.y0);
  return { gap, moved };
}

const ang = (a: number, d: number): Off => [d * Math.cos(a), d * Math.sin(a)];
const ring = (n: number, d: number, phase: number): Off[] =>
  Array.from({ length: n }, (_, k) => ang(phase + (2 * Math.PI * k) / n, d));
const C5: Off = [2000, 1500];
const UP = -Math.PI / 2; // toward the egg from C5
const TOWARD: Off = [0, -1];
const AWAY: Off = [0, 1];
const LEFT: Off = [-1, 0];

describe('tie2 mirrored fixtures', () => {
  it('T2: a Racer heading exactly along a Blocker normal slides to mirrored sides', () => {
    // Single Blocker straight ahead (exact tie: dot is exactly 0).
    const r = mirrorGap(C5[0], C5[1], [[0, -12]], TOWARD);
    expect(r.moved).toBeGreaterThan(1);
    expect(r.gap).toBeLessThanOrEqual(MIRROR_TOL);
  });

  it('T3: obstacle steering at a near-tie takes the canonical side for any sub-epsilon sign', () => {
    // A Cyan Racer on the ray from its Move slot through obstacle 0's centre,
    // so its seek direction is the obstacle normal up to Float32 rounding.
    // Whatever the rounding sign, it must slide to the same (canonical) side,
    // and its Amber mirror twin (same world) to the mirrored side.
    const cfg = buildMatchConfig('tactical', 'scaled', { rules: { ...SIM_RULES, commands: true } });
    const sides: number[] = [];
    for (const extra of [4, 8, 14, 20]) {
      const w = createMatch(cfg, SEED);
      const a = w.arena;
      const U = 5;
      const A = w.perTeam + 5;
      // Slot of a single-unit Move to (1108, 900): read from a probe world.
      const probe = createMatch(cfg, SEED);
      step(probe, [{ ...cmd(probe, CMD_MOVE, [U], TEAM_BLUE), x: 1108, y: 900 }]);
      const sx = probe.orders.slotX[U];
      const sy = probe.orders.slotY[U];
      const cx = a.obstacleX[0];
      const cy = a.obstacleY[0];
      const dx = cx - sx;
      const dy = cy - sy;
      const l = Math.hypot(dx, dy);
      const rr = a.obstacleR[0] + w.config.racer.radius + extra;
      const ux = cx + (dx / l) * rr;
      const uy = cy + (dy / l) * rr;
      placeUnit(w, U, ux, uy, -dx / l, -dy / l, LANE_CHANNEL, 1);
      placeUnit(w, A, a.width - ux, uy, dx / l, -dy / l, LANE_CHANNEL, 1);
      step(w, [
        { ...cmd(w, CMD_MOVE, [U], TEAM_BLUE), x: 1108, y: 900 },
        { ...cmd(w, CMD_MOVE, [A], TEAM_RED), x: a.width - 1108, y: 900 },
      ]);
      let gap = 0;
      for (let t = 0; t < 80; t++) {
        step(w);
        gap = Math.max(
          gap,
          Math.abs(w.posX[U] - (a.width - w.posX[A])),
          Math.abs(w.posY[U] - w.posY[A]),
        );
      }
      expect(gap, `mirror gap (extra ${extra})`).toBeLessThanOrEqual(MIRROR_TOL);
      expect(Math.abs(w.posY[U] - uy), 'slid').toBeGreaterThan(50);
      sides.push(Math.sign(w.posY[U] - uy));
    }
    // Cyan keeps t = (-ny, nx): with the normal pointing +x, that is +y.
    expect(sides).toEqual([1, 1, 1, 1]);
  });

  it('T4: away from ties the slide follows the heading as before (no team dependence)', () => {
    // Heading clearly to one side of the Blocker normal: both teams slide the
    // way they are heading, mirrored.
    const r = mirrorGap(C5[0], C5[1], [[0, -12]], [Math.SQRT1_2, -Math.SQRT1_2]);
    expect(r.moved).toBeGreaterThan(1);
    expect(r.gap).toBeLessThanOrEqual(MIRROR_TOL);
    expect(slideFlip(0.25, TEAM_RED)).toBe(slideFlip(0.25, TEAM_BLUE));
    expect(slideFlip(-0.25, TEAM_RED)).toBe(slideFlip(-0.25, TEAM_BLUE));
  });

  // T5: the C5 placements that mismatched before tie2 (Stage 4C control) and
  // match with it. These fail on the pre-Stage-5 tree (checked in scratch).
  const T5: [string, readonly Off[], Off, boolean][] = [
    ['symmetric ring 3, toward egg', ring(3, 12, UP), TOWARD, true],
    ['symmetric ring 3, stationary', ring(3, 12, UP), TOWARD, false],
    [
      'opposing pair (egg axis), toward egg',
      [
        [0, -12],
        [0, 12],
      ],
      TOWARD,
      true,
    ],
    [
      'opposing pair (egg axis), away',
      [
        [0, -12],
        [0, 12],
      ],
      AWAY,
      true,
    ],
    [
      'opposing pair (egg axis), stationary',
      [
        [0, -12],
        [0, 12],
      ],
      TOWARD,
      false,
    ],
    [
      'opposing pair (lateral), left',
      [
        [-12, 0],
        [12, 0],
      ],
      LEFT,
      true,
    ],
  ];
  for (const [name, offs, head, moving] of T5) {
    it(`T5: C5 mirror, ${name}`, () => {
      const r = mirrorGap(C5[0], C5[1], offs, head, moving);
      expect(r.gap).toBeLessThanOrEqual(MIRROR_TOL);
    });
  }
});
