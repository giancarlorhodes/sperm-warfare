/**
 * Phase 1C.1A.3 feasibility gate (Checkpoint A), driven ONLY through the
 * production pipeline: MatchController (screen px -> camera -> selection) ->
 * CommandQueue -> step(). Nothing here writes simulation state.
 *
 * Gate status at Checkpoint A (plan section 10): criteria 3 (cost) and 4
 * (safety) hold and are asserted here. Criteria 1 and 2 (a Blocker tactic
 * measurably delays Amber / improves Cyan's result) did NOT pass at the
 * approved tuning; they are measured, with sacrifice controls, by
 * `npx --no-install tsx bench/margins.ts` and await the human decision
 * (see TASKS.md 1C.1A.3). They are deliberately not asserted, so no test
 * pins a failing or unapproved tuning.
 */
import { describe, expect, it } from 'vitest';
import { buildMatchConfig, MATCH_RULES, ROLES } from '../../src/config';
import { RENDER } from '../../src/config/render';
import { MatchController } from '../../src/app/match-controller';
import { Camera } from '../../src/render/camera';
import {
  blockerCap,
  createMatch,
  keepOutRadius,
  REASON_TIME_LIMIT,
  RESULT_BLUE,
  RESULT_DRAW,
  RESULT_NONE,
  RESULT_RED,
  step,
  TEAM_BLUE,
  type World,
} from '../../src/sim';

const SEEDS = [20261221, 1, 2, 3, 4, 5, 6, 7];
type Preset = 'squad' | 'tactical';
const configs = {
  squad: buildMatchConfig('squad', 'scaled', { rules: MATCH_RULES }),
  tactical: buildMatchConfig('tactical', 'scaled', { rules: MATCH_RULES }),
};

function camera(): Camera {
  const cam = new Camera(4000, 2400, RENDER.arenaFitMargin);
  cam.setViewport(1600, 900);
  cam.setInsets(70, 70);
  return cam;
}
type Hook = (c: MatchController, cam: Camera, w: World) => void;
const at = (cam: Camera, x: number, y: number): [number, number] => [
  cam.worldToScreenX(x),
  cam.worldToScreenY(y),
];

interface Played {
  readonly w: World;
  readonly result: number;
  readonly maxBlocked: number;
  /** Largest intrusion (wu) of any body into the keep-out ring from stored positions; must be <= 0. */
  readonly keepOutIntrusion: number;
}

/** Plays a match: `start` at tick 0 (paused), `each` before every step. */
function play(preset: Preset, seed: number, start?: Hook, each?: Hook): Played {
  const w = createMatch(configs[preset], seed);
  const cam = camera();
  const c = new MatchController(w, cam);
  start?.(c, cam, w);
  let keepOutIntrusion = -Infinity;
  const K = keepOutRadius(w);
  while (w.match.result === RESULT_NONE && w.tick < 4000) {
    each?.(c, cam, w);
    step(w, c.commandsForStep());
    // Corrective A.1 (A2): the strict invariant, every tick, for every body
    // (Blockers AND morphing units), with no allowance.
    for (let i = 0; i < w.capacity; i++) {
      if (w.roles.body[i] === 0 || w.state[i] !== 0) continue;
      const d = Math.hypot(w.posX[i] - w.arena.eggX, w.posY[i] - w.arena.eggY);
      keepOutIntrusion = Math.max(keepOutIntrusion, K + w.roles.radius[i] - d);
    }
  }
  return { w, result: w.match.result, maxBlocked: w.roles.maxBlockedTicks, keepOutIntrusion };
}

/** Cyan's result as a score (win 1, draw 0, loss -1). */
const score = (r: number) => (r === RESULT_BLUE ? 1 : r === RESULT_RED ? -1 : 0);

/** G6: poor use, 30% converted at tick 0 and sent to Cyan's own channel mouth. */
const G6: Hook = (c, cam) => {
  c.selectAll();
  c.morph();
  c.move(...at(cam, 2000, 2050));
};

/** G8: Ctrl+A, convert, then order the whole army onto the egg. */
const G8: Hook = (c, cam, w) => {
  c.selectAll();
  c.morph();
  c.move(...at(cam, w.arena.eggX, w.arena.eggY));
};

/** G4 rear-guard (measured in bench/margins.ts): corner cut, then plug behind the vanguard. */
const CORNER: Hook = (c, cam) => {
  c.box(...at(cam, 1300, 2000), ...at(cam, 1720, 2360), false);
  c.move(...at(cam, 2000, 1500));
};
function channelLead(w: World, lo: number, hi: number): number {
  let y = Infinity;
  for (let i = lo; i < hi; i++) {
    if (w.state[i] === 0 && Math.abs(w.posX[i] - 2000) < 72 && w.posY[i] < 1995)
      y = Math.min(y, w.posY[i]);
  }
  return y;
}
function rearGuard(trigY: number): Hook {
  let done = false;
  return (c, cam, w) => {
    if (done || channelLead(w, 0, w.perTeam) > trigY) return;
    done = true;
    const b = channelLead(w, 0, w.perTeam);
    const r = channelLead(w, w.perTeam, w.capacity);
    c.box(...at(cam, 1925, b + 20), ...at(cam, 2075, Math.min(r + 4, 2000)), false);
    c.morph();
    c.hold();
  };
}

describe('Blocker feasibility gate (Checkpoint A): cost and safety', () => {
  for (const preset of ['squad', 'tactical'] as const) {
    it(
      `${preset}: over-converting into your own channel mouth is costly (>= 4/8 seeds worse)`,
      { timeout: 60_000 },
      () => {
        let worse = 0;
        for (const seed of SEEDS) {
          const control = play(preset, seed).result;
          const g6 = play(preset, seed, G6).result;
          if (score(g6) < score(control)) worse++;
        }
        expect(worse).toBeGreaterThanOrEqual(4);
      },
    );

    it(
      `${preset}: Blockers sent to the egg never enter the keep-out ring or win; every match ends`,
      { timeout: 60_000 },
      () => {
        for (const seed of SEEDS.slice(0, 4)) {
          const g = play(preset, seed, G8);
          expect(g.keepOutIntrusion).toBeLessThanOrEqual(0);
          expect([RESULT_BLUE, RESULT_RED, RESULT_DRAW]).toContain(g.result);
          expect(g.w.match.reason).not.toBe(REASON_TIME_LIMIT);
          expect(g.w.roles.blockers[TEAM_BLUE] + g.w.roles.morphingCount[TEAM_BLUE]).toBe(
            blockerCap(g.w),
          );
          if (g.result === RESULT_BLUE) {
            const u = g.w.match.contactUnit[TEAM_BLUE];
            expect(g.w.roles.role[u]).toBe(0);
            expect(g.w.roles.body[u]).toBe(0);
          }
        }
      },
    );

    it(
      `${preset}: rear-guard plugs end, bound Racer pins and cause no collision fallbacks`,
      { timeout: 60_000 },
      () => {
        const al = ROLES.antiLockdown;
        const rate = configs[preset].sim.tickRate;
        // One full episode, then the squeeze-through and the grace window.
        const blockedBound = (al.pinSeconds + al.passSeconds) * rate + al.pinGraceTicks;
        for (const seed of SEEDS) {
          const g = play(preset, seed, CORNER, rearGuard(1500));
          expect([RESULT_BLUE, RESULT_RED, RESULT_DRAW]).toContain(g.result);
          expect(g.w.match.reason).not.toBe(REASON_TIME_LIMIT);
          expect(g.maxBlocked).toBeLessThanOrEqual(blockedBound);
          expect(g.w.stats.totalCollisionFallbacks).toBe(0);
        }
      },
    );
  }
});

describe('controller feedback for B and H', () => {
  it('predicts exactly what the simulation accepts (cap, already, cooldown), also while paused', () => {
    const w = createMatch(configs.tactical, 3);
    const c = new MatchController(w, camera());
    c.selectAll();
    const m = c.morph();
    expect(m.requested).toBe(100);
    expect(m.accepted).toBe(30);
    expect(m.capacity).toBe(70);
    expect(m.command).not.toBeNull();
    const h = c.hold();
    expect(h.accepted).toBe(100);
    step(w, c.commandsForStep());
    expect(w.roles.morphAccepted[TEAM_BLUE]).toBe(m.accepted);
    expect(w.roles.holdAccepted[TEAM_BLUE]).toBe(h.accepted);
    const again = c.morph();
    expect(again.already).toBe(30);
    expect(again.accepted).toBe(0);
    expect(c.hold().already).toBe(100);
  });

  it('issues nothing once the match is decided', () => {
    const w = createMatch(configs.squad, 1);
    const c = new MatchController(w, camera());
    while (w.match.result === RESULT_NONE) step(w, c.commandsForStep());
    c.selectAll();
    expect(c.morph().command).toBeNull();
    expect(c.hold().command).toBeNull();
  });
});
