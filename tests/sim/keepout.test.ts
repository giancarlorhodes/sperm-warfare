/**
 * Phase 1C.1A.3 Corrective Checkpoint A.1: the egg keep-out ring is a hard
 * invariant for specialist bodies (Codex review A2, final clarifications FC1
 * and FC2). After every step, every Blocker or morphing unit, measured from its
 * STORED Float32 position, satisfies
 *   dist(centre, egg) >= membraneRadius + eggKeepOut + radius
 * with no negative tolerance.
 */
import { describe, expect, it } from 'vitest';
import { buildMatchConfig, MATCH_RULES, ROLES } from '../../src/config';
import { RENDER } from '../../src/config/render';
import { MatchController } from '../../src/app/match-controller';
import { Camera } from '../../src/render/camera';
import { LANE_CHANNEL } from '../../src/config/arena';
import {
  blockerRadius,
  CMD_HOLD,
  CMD_MORPH,
  CMD_MOVE,
  createMatch,
  keepOutClear,
  keepOutRadius,
  projectFromKeepOut,
  RESULT_NONE,
  step,
  TEAM_BLUE,
  type Command,
  type CommandKind,
  type World,
} from '../../src/sim';
import { placeUnit } from '../../bench/scenarios';

function camera(): Camera {
  const cam = new Camera(4000, 2400, RENDER.arenaFitMargin);
  cam.setViewport(1600, 900);
  cam.setInsets(70, 70);
  return cam;
}

/** Largest intrusion (wu) of any body into the keep-out ring, from stored positions; <= 0 is valid. */
export function keepOutIntrusion(w: World): number {
  const K = keepOutRadius(w);
  let worst = -Infinity;
  for (let i = 0; i < w.capacity; i++) {
    if (w.roles.body[i] === 0 || w.alive[i] === 0 || w.state[i] !== 0) continue;
    const dx = w.posX[i] - w.arena.eggX;
    const dy = w.posY[i] - w.arena.eggY;
    worst = Math.max(worst, K + w.roles.radius[i] - Math.sqrt(dx * dx + dy * dy));
  }
  return worst;
}

describe('A2: bodies never enter the egg keep-out ring (production controller)', () => {
  for (const preset of ['squad', 'tactical'] as const) {
    it(`${preset}: converting the first Cyan Racer just outside the ring (0-6 wu clearance, every tick)`, () => {
      const config = buildMatchConfig(preset, 'scaled', { rules: MATCH_RULES });
      for (let clearance = 0; clearance <= 6; clearance++) {
        const w = createMatch(config, 20261221);
        const cam = camera();
        const c = new MatchController(w, cam);
        const K = keepOutRadius(w);
        // A Racer moves up to speedMax / tickRate (+ separation push) per tick, so
        // a 1 wu band can be skipped: each case converts the first Racer whose
        // clearance is in [c, c + one tick of travel + 1).
        const band = w.config.racer.speedMax / w.config.sim.tickRate + 1;
        let tried = false;
        let worst = -Infinity;
        while (w.match.result === RESULT_NONE && w.tick < 3000) {
          if (!tried) {
            for (let i = 0; i < w.perTeam; i++) {
              const d = Math.hypot(w.posX[i] - w.arena.eggX, w.posY[i] - w.arena.eggY);
              const gap = d - K - w.config.racer.radius;
              if (gap >= clearance && gap < clearance + band) {
                tried = true;
                c.click(cam.worldToScreenX(w.posX[i]), cam.worldToScreenY(w.posY[i]), false);
                c.morph();
                break;
              }
            }
          }
          step(w, c.commandsForStep());
          worst = Math.max(worst, keepOutIntrusion(w));
        }
        expect(tried).toBe(true);
        expect(worst).toBeLessThanOrEqual(0);
      }
    });
  }
});

const tacticalConfig = buildMatchConfig('tactical', 'scaled', { rules: MATCH_RULES });
let seq = 0;
function cmd(w: World, kind: CommandKind, ids: number[], team = TEAM_BLUE, x = 0, y = 0): Command {
  return { tick: w.tick, seq: ++seq, team, kind, ids: Int32Array.from(ids), x, y };
}

describe('FC1: the keep-out projection survives Float32 storage', () => {
  // Every coordinate is < 4096 = 2^12: one Float32 step is at most 2^-12 wu,
  // rounding to nearest errs by half of it per axis, so a stored distance errs
  // by at most sqrt(2) * 2^-13 (~1.73e-4 wu).
  const FLOAT32_DIST_ERR = Math.SQRT2 * 2 ** -13;

  it('the configured margin exceeds the Float32 distance error', () => {
    // keepOutClear tests with half the margin; projection adds the whole margin.
    expect(ROLES.blocker.keepOutMargin * 0.5).toBeGreaterThan(FLOAT32_DIST_ERR);
  });

  /** Projects (x, y), stores it as Float32 like world.posX/posY, checks the strict invariant. */
  function storedClearance(w: World, x: number, y: number, r: number): number {
    const out = new Float64Array(2);
    projectFromKeepOut(w, x, y, r, out);
    const sx = Math.fround(out[0]);
    const sy = Math.fround(out[1]);
    return Math.hypot(sx - w.arena.eggX, sy - w.arena.eggY) - (keepOutRadius(w) + r);
  }

  it('32 angles, from inside, on and just outside the boundary, both body radii', () => {
    const w = createMatch(tacticalConfig, 1);
    const K = keepOutRadius(w);
    for (const r of [w.config.racer.radius, blockerRadius(w)]) {
      for (let a = 0; a < 32; a++) {
        const ux = Math.cos((2 * Math.PI * a) / 32);
        const uy = Math.sin((2 * Math.PI * a) / 32);
        for (const d of [0, 1, K * 0.5, K + r - 1, K + r - 1e-4, K + r, K + r + 1e-4]) {
          const x = Math.fround(w.arena.eggX + ux * d);
          const y = Math.fround(w.arena.eggY + uy * d);
          expect(storedClearance(w, x, y, r)).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });

  it('boundary points near Float32 step-size changes (x ~ 2048, y ~ 256 / 512)', () => {
    const w = createMatch(tacticalConfig, 1);
    const { eggX, eggY } = w.arena;
    for (const r of [w.config.racer.radius, blockerRadius(w)]) {
      const k = keepOutRadius(w) + r;
      const pts: [number, number][] = [];
      for (const tx of [2048 - 1e-3, 2048, 2048 + 1e-3]) {
        const dy = Math.sqrt(k * k - (tx - eggX) ** 2);
        pts.push([tx, eggY + dy], [tx, eggY - dy]);
      }
      for (const ty of [256 - 1e-3, 256, 256 + 1e-3, 512 - 1e-3, 512, 512 + 1e-3]) {
        const dx = Math.sqrt(k * k - (ty - eggY) ** 2);
        pts.push([eggX + dx, ty], [eggX - dx, ty]);
      }
      for (const [x, y] of pts) {
        // On the boundary, a hair inside, and moved 2 wu inwards.
        for (const f of [1, 1 - 1e-7, 1 - 2 / k]) {
          const px = Math.fround(eggX + (x - eggX) * f);
          const py = Math.fround(eggY + (y - eggY) * f);
          expect(storedClearance(w, px, py, r)).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });

  it('4096 seeded angles just inside the ring stay valid after storage', () => {
    const w = createMatch(tacticalConfig, 1);
    const r = blockerRadius(w);
    const k = keepOutRadius(w) + r;
    for (let a = 0; a < 4096; a++) {
      const t = (2 * Math.PI * (a + 0.37)) / 4096;
      const x = Math.fround(w.arena.eggX + Math.cos(t) * (k - 0.01));
      const y = Math.fround(w.arena.eggY + Math.sin(t) * (k - 0.01));
      expect(storedClearance(w, x, y, r)).toBeGreaterThanOrEqual(0);
    }
  });

  it('a body exactly at the egg centre is projected (straight down) and clear', () => {
    const w = createMatch(tacticalConfig, 1);
    const out = new Float64Array(2);
    projectFromKeepOut(w, w.arena.eggX, w.arena.eggY, blockerRadius(w), out);
    expect(out[0]).toBe(w.arena.eggX);
    expect(out[1]).toBeGreaterThan(w.arena.eggY);
    expect(keepOutClear(w, Math.fround(out[0]), Math.fround(out[1]), blockerRadius(w))).toBe(true);
  });
});

describe('A2: bodies driven at the egg stay out (strict, every tick)', () => {
  /** Blue Blockers just outside the ring below the egg, as listed. */
  function ringBlockers(w: World, ids: number[]): void {
    const k = keepOutRadius(w) + blockerRadius(w) + 1;
    ids.forEach((i, n) => {
      const t = Math.PI / 2 + (n - (ids.length - 1) / 2) * 0.09;
      placeUnit(
        w,
        i,
        w.arena.eggX + Math.cos(t) * k,
        w.arena.eggY + Math.sin(t) * k,
        0,
        -1,
        LANE_CHANNEL,
        2,
      );
    });
  }

  it('Blockers ordered to Move onto the egg never intrude', () => {
    const w = createMatch(tacticalConfig, 41);
    const ids = [0, 1, 2, 3, 4];
    ringBlockers(w, ids);
    step(w, [cmd(w, CMD_MORPH, ids)]);
    let worst = keepOutIntrusion(w);
    for (let t = 0; t < 40; t++) {
      step(w);
      worst = Math.max(worst, keepOutIntrusion(w));
    }
    step(w, [cmd(w, CMD_MOVE, ids, TEAM_BLUE, w.arena.eggX, w.arena.eggY)]);
    while (w.tick < 400 && w.match.result === RESULT_NONE) {
      step(w);
      worst = Math.max(worst, keepOutIntrusion(w));
    }
    expect(w.roles.morphCompleted[TEAM_BLUE]).toBe(ids.length);
    expect(worst).toBeLessThanOrEqual(0);
  });

  it('growing and holding at the ring edge while the enemy crowds in: never intrudes', () => {
    const w = createMatch(tacticalConfig, 42);
    const ids = [0, 1, 2, 3, 4, 5, 6];
    ringBlockers(w, ids);
    step(w, [cmd(w, CMD_MORPH, ids), cmd(w, CMD_HOLD, ids)]);
    let worst = -Infinity;
    while (w.tick < 1200 && w.match.result === RESULT_NONE) {
      step(w);
      worst = Math.max(worst, keepOutIntrusion(w));
    }
    expect(worst).toBeLessThanOrEqual(0);
  });
});
