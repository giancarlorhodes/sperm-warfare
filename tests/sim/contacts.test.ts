/**
 * Phase 1C.1A.3 Corrective Checkpoint A.1: Blocker contact correctness
 * (Codex review A1 grid freshness, A3 squeeze fallback and mirror fairness).
 * Unit-level: units may be placed directly; gameplay tests never write state.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildMatchConfig, MATCH_RULES, ROLES } from '../../src/config';
import { LANE_CHANNEL } from '../../src/config/arena';
import {
  CMD_HOLD,
  CMD_MORPH,
  createMatch,
  isClear,
  keepOutRadius,
  obstructsAt,
  queryRadius,
  rebuildGrid,
  resolveContacts,
  RESULT_NONE,
  step,
  type Command,
  type World,
} from '../../src/sim';
import { placeUnit } from '../../bench/scenarios';

const tactical = buildMatchConfig('tactical', 'scaled', { rules: MATCH_RULES });
const SLACK = ROLES.blocker.contactSlack;

function cmd(w: World, kind: typeof CMD_MORPH | typeof CMD_HOLD, ids: number[], team = 0): Command {
  return {
    tick: w.tick,
    seq: w.tick * 10 + kind + team,
    team,
    kind,
    ids: Int32Array.from(ids),
    x: 0,
    y: 0,
  };
}

/** Morphs the listed units where they stand (open channel water) and lets them complete. */
function blockersAt(w: World, ids: number[], pos: [number, number][], team = 0): void {
  ids.forEach((i, k) => placeUnit(w, i, pos[k][0], pos[k][1], 0, -1, LANE_CHANNEL, 1));
  step(w, [cmd(w, CMD_MORPH, ids, team), cmd(w, CMD_HOLD, ids, team)]);
  for (let t = 0; t < 31; t++) step(w);
}

/**
 * Largest overlap between a non-passing Racer and an obstructing Blocker on
 * the STORED final positions (brute force). Overlaps of Racers the simulation
 * counted as unresolved this step are reported separately (U3: allowed only
 * if counted, <= the Racer radius, and resolved within 10 ticks). Pass
 * eligibility is evaluated for the step just run (index w.tick - 1) with the
 * simulation's own rule. No growth allowance (A.1.1: growth runs before the
 * audit and must leave valid geometry itself).
 */
function residuals(w: World): { settled: number; unresolved: number } {
  let m = 0;
  let un = 0;
  for (let s = 0; s < w.capacity; s++) {
    if (w.roles.body[s] === 0 || w.state[s] !== 0 || w.alive[s] === 0) continue;
    for (let j = 0; j < w.capacity; j++) {
      if (j === s || w.state[j] !== 0 || w.alive[j] === 0 || w.roles.body[j] === 1) continue;
      if (!obstructsAt(w, s, j, w.tick - 1)) continue;
      const o =
        w.roles.radius[s] +
        w.roles.radius[j] -
        Math.hypot(w.posX[s] - w.posX[j], w.posY[s] - w.posY[j]);
      if (w.roles.unresolvedTicks[j] > 0) un = Math.max(un, o);
      else m = Math.max(m, o);
    }
  }
  return { settled: m, unresolved: un };
}

describe('A1: contact queries see post-integration positions', () => {
  it('finds a Racer that crossed grid cells after the grid was built', () => {
    const w = createMatch(tactical, 1);
    blockersAt(w, [0], [[1997, 1500]]);
    // Racer 1 starts two cells away; the grid is built there, then it "integrates" into contact.
    placeUnit(w, 1, 2032, 1500, -1, 0, LANE_CHANNEL, 1);
    rebuildGrid(w);
    w.posX[1] = 2008; // 11 wu from the Blocker centre: 4 wu overlap (sum of radii 15)
    resolveContacts(w);
    const d = Math.hypot(w.posX[1] - w.posX[0], w.posY[1] - w.posY[0]);
    expect(d).toBeGreaterThanOrEqual(w.roles.radius[0] + w.roles.radius[1] - SLACK);
  });

  it('resolves a Blocker pair whose cells are stale (once-only pair, both sides seen)', () => {
    const w = createMatch(tactical, 1);
    blockersAt(
      w,
      [0, 1],
      [
        [1985, 1500],
        [2040, 1500],
      ],
    );
    rebuildGrid(w);
    w.posX[1] = 2001; // moved into contact after the grid was built (overlap 4)
    resolveContacts(w);
    const d = Math.hypot(w.posX[1] - w.posX[0], w.posY[1] - w.posY[0]);
    expect(d).toBeGreaterThan(17);
  });
});

describe('A3: squeeze fallback leaves a bounded residual', () => {
  it('a held 7-Blocker wall keeps every non-passing Racer within contactSlack (U3)', () => {
    const w = createMatch(tactical, 20261221);
    const ids = [0, 1, 2, 3, 4, 5, 6];
    ids.forEach((i) => placeUnit(w, i, 1940 + (120 * (i + 0.5)) / 7, 1500, 0, -1, LANE_CHANNEL, 1));
    step(w, [cmd(w, CMD_MORPH, ids)]);
    let worst = 0;
    let worstUnresolved = 0;
    while (w.tick < 450 && w.match.result === RESULT_NONE) {
      step(w, w.tick === 200 ? [cmd(w, CMD_HOLD, ids)] : []);
      const r = residuals(w);
      worst = Math.max(worst, r.settled);
      worstUnresolved = Math.max(worstUnresolved, r.unresolved);
    }
    expect(worst).toBeLessThanOrEqual(SLACK + 1e-6);
    expect(worstUnresolved).toBeLessThanOrEqual(w.config.racer.radius);
    expect(w.roles.maxUnresolvedTicks).toBeLessThanOrEqual(10);
    expect(w.roles.maxResidual).toBeLessThanOrEqual(w.config.racer.radius);
  });
});

describe('A3: coincident centres are mirror-fair', () => {
  it('mirrored coincident pairs are displaced with x negated and y kept', () => {
    const w = createMatch(tactical, 2);
    const pt = w.perTeam;
    const W = w.arena.width;
    blockersAt(w, [0], [[1900, 1500]], 0);
    blockersAt(w, [pt], [[W - 1900, 1500]], 1);
    placeUnit(w, 5, w.posX[0], w.posY[0], 0, -1, LANE_CHANNEL, 1);
    placeUnit(w, pt + 5, w.posX[pt], w.posY[pt], 0, -1, LANE_CHANNEL, 1);
    const bx = w.posX[5];
    const rx = w.posX[pt + 5];
    const y0 = w.posY[5];
    rebuildGrid(w);
    resolveContacts(w);
    const dBx = w.posX[5] - bx;
    const dRx = w.posX[pt + 5] - rx;
    expect(Math.abs(dBx) + Math.abs(w.posY[5] - y0)).toBeGreaterThan(0.1);
    // Mirror-exact up to Float32 storage: one ulp at 2048 <= x < 4096 is 2^-12.
    const ULP = 2 ** -12;
    expect(Math.abs(dRx + dBx)).toBeLessThanOrEqual(ULP);
    expect(Math.abs(w.posY[pt + 5] - w.posY[5])).toBeLessThanOrEqual(ULP);
  });
});

describe('A3/A.1.1/A.1.2: the contact, growth, emergency and audit hot paths allocate nothing', () => {
  // Static scan (a heap delta is not proof): no closures, `new`, array
  // literals or allocating array methods inside any per-tick function.
  const scan: [string, string[]][] = [
    [
      'src/sim/contacts.ts',
      [
        'resolveContacts',
        'computeBlockerInfluence',
        'resolveRacer',
        'resolveRolledBack',
        'maxOverlapAt',
        'coincidentPush',
      ],
    ],
    [
      'src/sim/roles.ts',
      ['updateMorphs', 'applyMorph', 'rankMorphCandidates', 'obstructsAt', 'nextMorphRadius'],
    ],
    ['src/sim/geometry-audit.ts', ['auditContacts']],
    // A.1.2: emergency passage (final pass) and the held-anchor steering branch.
    [
      'src/sim/emergency.ts',
      ['updateEmergency', 'physicallyClear', 'closeEpisode', 'openEpisode', 'inEmergencyWindow'],
    ],
    ['src/sim/steering.ts', ['computeSteering']],
  ];
  for (const [file, names] of scan) {
    it(`${file}: ${names.join(', ')}`, () => {
      const src = readFileSync(file, 'utf8');
      for (const name of names) {
        const m = new RegExp(`\\n(export )?function ${name}\\(`).exec(src);
        expect(m, name).not.toBeNull();
        const start = m!.index + 1;
        const rest = src.slice(start + 10);
        const end = rest.search(/\n(export )?(function|const|let|class) /);
        const fn = src.slice(start, end < 0 ? undefined : start + 10 + end);
        // The body only (parameter types such as callbacks contain '=>').
        const body = fn.slice(fn.indexOf('{\n')).replace(/\/\/.*|\/\*[\s\S]*?\*\//g, '');
        expect(body, name).not.toMatch(
          /=>|\bnew\b|Array\.from|\.map\(|\.slice\(|\.filter\(|\.sort\(|\[\]|\{ \.\.\./,
        );
      }
    });
  }
});

/** Seeded LCG for layouts (tests only; the simulation uses src/sim/rng.ts). */
function lcg(seed: number): () => number {
  let h = seed >>> 0;
  return () => (h = (Math.imul(h, 1103515245) + 12345) >>> 0) / 4294967296;
}

describe('A1: more grid freshness cases', () => {
  it('unequal radii: a growing unit that crossed cells is still separated from a Blocker', () => {
    const w = createMatch(tactical, 3);
    blockersAt(w, [0], [[1997, 1500]]);
    placeUnit(w, 1, 2045, 1500, -1, 0, LANE_CHANNEL, 1);
    step(w, [cmd(w, CMD_MORPH, [1])]);
    for (let t = 0; t < 12; t++) step(w);
    expect(w.roles.morphing[1]).toBe(1);
    const r1 = w.roles.radius[1];
    expect(r1).toBeGreaterThan(w.config.racer.radius);
    rebuildGrid(w);
    w.posX[1] = w.posX[0] + w.roles.radius[0] + r1 - 4; // crossed into contact after the build
    w.posY[1] = w.posY[0];
    resolveContacts(w);
    const d = Math.hypot(w.posX[1] - w.posX[0], w.posY[1] - w.posY[0]);
    expect(d).toBeGreaterThan(w.roles.radius[0] + r1 - 4);
  });

  it('queryRadius after a rebuild equals brute force on seeded random layouts', () => {
    const w = createMatch(tactical, 4);
    const rnd = lcg(99);
    const out = new Int32Array(w.capacity);
    for (let layout = 0; layout < 5; layout++) {
      for (let i = 0; i < w.capacity; i++) {
        w.posX[i] = 1800 + rnd() * 400;
        w.posY[i] = 1300 + rnd() * 400;
      }
      rebuildGrid(w);
      for (let q = 0; q < 40; q++) {
        const x = 1800 + rnd() * 400;
        const y = 1300 + rnd() * 400;
        const r = 5 + rnd() * 40;
        const n = queryRadius(w, x, y, r, out);
        const got = Array.from(out.subarray(0, n)).sort((a, b) => a - b);
        const want: number[] = [];
        for (let i = 0; i < w.capacity; i++) {
          if (
            w.alive[i] === 1 &&
            w.state[i] === 0 &&
            Math.hypot(w.posX[i] - x, w.posY[i] - y) <= r
          ) {
            want.push(i);
          }
        }
        expect(got).toEqual(want);
      }
    }
  });
});

/** A.1.2 measured inherited overlap of the held dense cluster, step 0 included (wu). */
const HELD_OVERLAP = 5.5879;
describe('A1/A3: dense cluster (30 held Blockers, 100 Racers of both teams)', () => {
  function dense(hold: boolean) {
    const w = createMatch(tactical, 7);
    const rnd = lcg(12345);
    const pt = w.perTeam;
    const bl = Array.from({ length: 30 }, (_, k) => k);
    for (const i of bl)
      placeUnit(w, i, 1960 + rnd() * 80, 1470 + rnd() * 60, 0, -1, LANE_CHANNEL, 1);
    for (let k = 30; k < 80; k++)
      placeUnit(w, k, 1950 + rnd() * 100, 1460 + rnd() * 80, 0, -1, LANE_CHANNEL, 1);
    for (let k = 0; k < 50; k++)
      placeUnit(w, pt + k, 1950 + rnd() * 100, 1460 + rnd() * 80, 0, -1, LANE_CHANNEL, 1);
    step(w, hold ? [cmd(w, CMD_MORPH, bl), cmd(w, CMD_HOLD, bl)] : [cmd(w, CMD_MORPH, bl)]);
    // A.1.2: step 0 (the acceptance step) is audited too.
    const r0 = residuals(w);
    let settled = r0.settled;
    let unresolved = r0.unresolved;
    let tissue = 0;
    let keepOut = 0;
    const K = keepOutRadius(w);
    while (w.tick < 300 && w.match.result === RESULT_NONE) {
      step(w);
      const r = residuals(w);
      settled = Math.max(settled, r.settled);
      unresolved = Math.max(unresolved, r.unresolved);
      for (let i = 0; i < w.capacity; i++) {
        if (w.state[i] !== 0) continue;
        if (!isClear(w.arena, w.posX[i], w.posY[i], w.roles.radius[i])) tissue++;
        if (
          w.roles.body[i] === 1 &&
          Math.hypot(w.posX[i] - w.arena.eggX, w.posY[i] - w.arena.eggY) < K + w.roles.radius[i]
        ) {
          keepOut++;
        }
      }
    }
    return { w, settled, unresolved, tissue, keepOut };
  }
  // A.1.4 closure: one run per variant (held and no-Hold kept separate),
  // shared by every test below; dense() is deterministic and never mutated.
  const denseCache = new Map<boolean, ReturnType<typeof dense>>();
  function denseRun(hold: boolean): ReturnType<typeof dense> {
    let d = denseCache.get(hold);
    if (!d) {
      d = dense(hold);
      denseCache.set(hold, d);
    }
    return d;
  }

  it('safety holds: tissue, keep-out, settled residual; anti-lockdown frees enclosed Racers', () => {
    for (const hold of [false, true]) {
      const d = denseRun(hold);
      expect(d.w.roles.blockers[0] + d.w.roles.morphFailed[0]).toBe(30);
      expect(d.tissue).toBe(0);
      expect(d.keepOut).toBe(0);
      expect(d.w.stats.totalCollisionFallbacks).toBe(0);
      expect(d.settled).toBeLessThanOrEqual(SLACK + 1e-6);
      // An enclosed Racer is freed by anti-lockdown at the latest.
      const al = ROLES.antiLockdown;
      expect(d.w.roles.maxUnresolvedTicks).toBeLessThanOrEqual(
        al.pinSeconds * tactical.sim.tickRate,
      );
    }
  });

  // U3 (human-approved, unchanged): an unresolved overlap ends within 10
  // ticks and never exceeds the Racer radius. A.1 measured 18 / 90 ticks and
  // 6.74 wu here; A.1.1 met the run without Hold, held 15 ticks. A.1.2: the
  // five-tick emergency passage meets the run held as well. The held overlap
  // is INHERITED (Racer 53 overlapped unit 3 by 7.89 wu before the Morph was
  // accepted; HD-R4 Open category): measured, now including step 0, as
  // HELD_OVERLAP below - it.fails plus a worsening guard (A12-06).
  it('U3 10-tick bound in an enclosing cluster, without Hold', () => {
    expect(denseRun(false).w.roles.maxUnresolvedTicks).toBeLessThanOrEqual(10);
  });
  it('U3 10-tick bound in an enclosing cluster, held', () => {
    expect(denseRun(true).w.roles.maxUnresolvedTicks).toBeLessThanOrEqual(10);
  });
  it.fails(
    `U3 unresolved overlap <= Racer radius in a held enclosing cluster (OPEN, inherited: ${HELD_OVERLAP})`,
    () => {
      const v = denseRun(true).unresolved;
      if (!Number.isFinite(v) || v <= 0) return; // invalid setup must not satisfy it.fails
      expect(v).toBeLessThanOrEqual(tactical.racer.radius);
    },
  );
  it(`held enclosing cluster: inherited unresolved overlap does not worsen past ${HELD_OVERLAP}`, () => {
    expect(denseRun(true).unresolved).toBeLessThanOrEqual(HELD_OVERLAP + 2e-4);
  });
  // R6 dense conversion guard (approved: >= 90% of A.1.1 = 18 without Hold,
  // 10 held). Held: 13 (met). Without Hold: 13 - BREACHED (stop condition 6,
  // NOT an approved Open category; reported for a human decision). Isolated
  // by measurement: R1's pass-3 rollback order alone gives 14, emergency
  // passage 13; reverting R1 restores 18. it.fails keeps the breach visible.
  // HD-1 (A.1.4 Readiness Closure, human-approved): this artificial,
  // directly placed fixture is a historical engineering STRESS BENCHMARK.
  // Historical target >= 17 (A.1.1 measured 18): UNMET, kept below as it.fails;
  // it no longer gates A.2. Current measured baseline: 13. Approved stress
  // non-regression floor: >= 13 (ordinary test below). The 18 -> 13 attribution
  // above is provisional (supported only by a prior-session transcript record).
  // Realistic Battle-density player scenarios can still convert poorly
  // (A.1.4: 34-43% of resolved Morphs). Nothing here shows the congestion is
  // solved. If >= 17 is ever met, the it.fails turns red: review it and
  // convert it to an ordinary test.
  it('dense conversion guard, held (>= 9 of A.1.1 10)', () => {
    expect(denseRun(true).w.roles.blockers[0]).toBeGreaterThanOrEqual(9);
  });
  it.fails('dense conversion guard, without Hold (>= 17 of A.1.1 18; BREACHED: 13)', () => {
    const d = denseRun(false);
    if (d.w.roles.blockers[0] + d.w.roles.morphFailed[0] !== 30) return; // invalid setup
    expect(d.w.roles.blockers[0]).toBeGreaterThanOrEqual(17);
  });
  it('dense conversion stress floor, without Hold (>= 13; approved HD-1 non-regression floor; historical target >= 17 remains unmet)', () => {
    const d = denseRun(false);
    expect(d.w.roles.blockers[0] + d.w.roles.morphFailed[0], 'Morph accounting').toBe(30);
    expect(d.w.roles.blockers[0], 'dense no-Hold completed').toBeGreaterThanOrEqual(13);
  });
  it('unresolved overlap stays within the Racer radius without Hold', () => {
    expect(denseRun(false).unresolved).toBeLessThanOrEqual(tactical.racer.radius);
  });
});

describe('A3: no freezing, tunnelling or oscillation at a held wall', () => {
  function segDist(ax: number, ay: number, bx: number, by: number, px: number, py: number): number {
    const dx = bx - ax;
    const dy = by - ay;
    const l = dx * dx + dy * dy;
    const t = l > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
    return Math.hypot(ax + t * dx - px, ay + t * dy - py);
  }

  it('a single held Blocker: traffic slides around it with no pass grants (no freezing)', () => {
    const w = createMatch(tactical, 20261221);
    placeUnit(w, 0, 2000, 1500, 0, -1, LANE_CHANNEL, 1);
    step(w, [cmd(w, CMD_MORPH, [0])]);
    while (w.tick < 200) step(w);
    step(w, [cmd(w, CMD_HOLD, [0])]);
    let crossed = 0;
    while (w.tick < 700 && w.match.result === RESULT_NONE) {
      step(w);
      for (let i = w.perTeam; i < w.capacity; i++) {
        if (w.prevY[i] >= 1500 && w.posY[i] < 1500 && Math.abs(w.posX[i] - 2000) < 40) crossed++;
      }
    }
    expect(crossed).toBeGreaterThan(10);
    expect(w.roles.passGrants).toBe(0);
    expect(w.roles.maxUnresolvedTicks).toBe(0);
  });

  it('no swept step of a non-passing Racer enters a Blocker body; alternation <= 10 ticks', () => {
    for (const pinSeconds of [ROLES.antiLockdown.pinSeconds, 60]) {
      const config = buildMatchConfig('tactical', 'scaled', {
        rules: MATCH_RULES,
        roles: { ...ROLES, antiLockdown: { ...ROLES.antiLockdown, pinSeconds } },
      });
      const w = createMatch(config, 20261221);
      const ids = [0, 1, 2, 3, 4, 5, 6];
      ids.forEach((i) =>
        placeUnit(w, i, 1940 + (120 * (i + 0.5)) / 7, 1500, 0, -1, LANE_CHANNEL, 1),
      );
      step(w, [cmd(w, CMD_MORPH, ids)]);
      while (w.tick < 200) step(w);
      step(w, [cmd(w, CMD_HOLD, ids)]);
      let deepest = -Infinity;
      let alternation = 0;
      const run = new Int32Array(w.capacity);
      const lx = new Float64Array(w.capacity);
      const ly = new Float64Array(w.capacity);
      while (w.tick < 450 && w.match.result === RESULT_NONE) {
        step(w);
        for (let i = w.perTeam; i < w.capacity; i++) {
          if (w.state[i] !== 0) continue;
          const sx = w.posX[i] - w.prevX[i];
          const sy = w.posY[i] - w.prevY[i];
          run[i] = sx * lx[i] + sy * ly[i] < 0 ? run[i] + 1 : 0;
          alternation = Math.max(alternation, run[i]);
          lx[i] = sx;
          ly[i] = sy;
          if (!obstructsAt(w, ids[0], i, w.tick - 1)) continue;
          for (const s of ids) {
            const pen =
              w.roles.radius[s] +
              w.roles.radius[i] -
              segDist(w.prevX[i], w.prevY[i], w.posX[i], w.posY[i], w.posX[s], w.posY[s]);
            deepest = Math.max(deepest, pen);
          }
        }
      }
      // The swept centre never comes within the Blocker's own radius.
      expect(deepest).toBeLessThan(w.config.racer.radius);
      expect(alternation).toBeLessThanOrEqual(10);
    }
  });

  function opposing(): { w: World; settled: number; unresolved: number } {
    const w = createMatch(tactical, 20261221);
    const pt = w.perTeam;
    const b = [0, 1, 2, 3, 4, 5, 6];
    const r = b.map((k) => pt + k);
    b.forEach((i) => placeUnit(w, i, 1940 + (120 * (i + 0.5)) / 7, 1500, 0, -1, LANE_CHANNEL, 1));
    r.forEach((i, k) =>
      placeUnit(w, i, 1940 + (120 * (k + 0.5)) / 7, 1530, 0, -1, LANE_CHANNEL, 1),
    );
    step(w, [cmd(w, CMD_MORPH, b), cmd(w, CMD_MORPH, r, 1)]);
    let settled = 0;
    let unresolved = 0;
    while (w.tick < 450 && w.match.result === RESULT_NONE) {
      step(w, w.tick === 200 ? [cmd(w, CMD_HOLD, b), cmd(w, CMD_HOLD, r, 1)] : []);
      const x = residuals(w);
      settled = Math.max(settled, x.settled);
      unresolved = Math.max(unresolved, x.unresolved);
    }
    return { w, settled, unresolved };
  }

  it('opposing held walls with traffic both ways: settled and unresolved overlap bounded', () => {
    const o = opposing();
    expect(o.settled).toBeLessThanOrEqual(SLACK + 1e-6);
    expect(o.unresolved).toBeLessThanOrEqual(o.w.config.racer.radius);
    expect(o.w.roles.maxUnresolvedTicks).toBeLessThanOrEqual(
      ROLES.antiLockdown.pinSeconds * tactical.sim.tickRate,
    );
  });

  // U3 (A.1 measured 12 ticks: a Racer wedged between two friendly and one
  // enemy Blocker; it.fails until A.1.1).
  it('opposing held walls: U3 10-tick unresolved bound', () => {
    expect(opposing().w.roles.maxUnresolvedTicks).toBeLessThanOrEqual(10);
  });
});
