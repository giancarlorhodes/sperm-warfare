import { describe, expect, it } from 'vitest';
import { isolate, placeUnit } from '../../bench/scenarios';
import { buildMatchConfig } from '../../src/config';
import { LANE_CHANNEL, LANE_COUNT } from '../../src/config/arena';
import {
  arrivedCount,
  createMatch,
  hashArrival,
  hashWorld,
  NO_BAND,
  obstacleClearance,
  processArrivals,
  resetMatch,
  sampleSeparationNeighbors,
  rebuildGrid,
  step,
  STATE_ABSORBED,
  STATE_ORBITING,
  STATE_SWIMMING,
  swimmingCount,
  TEAM_BLUE,
  TEAM_RED,
  type World,
} from '../../src/sim';

const config = buildMatchConfig('reference', 'fixed', { perTeam: 400 });

/** Places unit i (and nothing else moves it) just inside the arrival zone at unit direction (ux, uy). */
function placeAtZone(w: World, i: number, ux: number, uy: number, inset = 2): void {
  const a = w.arena;
  const r = a.arrivalRadius - inset;
  const last = a.lanes[w.team[i]][LANE_CHANNEL].length - 1;
  placeUnit(w, i, a.eggX + ux * r, a.eggY + uy * r, -ux, -uy, LANE_CHANNEL, last);
}

/** Mirror partner of a zone placement (Red unit perTeam + i). */
function placeMirrored(w: World, i: number, ux: number, uy: number): void {
  placeAtZone(w, i, ux, uy);
  placeAtZone(w, w.perTeam + i, -ux, uy);
}

function totalCapacity(w: World): number {
  let n = 0;
  for (let b = 0; b < w.bandCapacity.length; b++) n += w.bandCapacity[b];
  return n;
}

describe('arrival zone geometry', () => {
  it('uses arrivalRadius = membraneRadius + orbitBands * bandSpacing', () => {
    const w = createMatch(config, 1);
    const ar = config.arrival;
    expect(w.arena.arrivalRadius).toBe(w.arena.membraneRadius + ar.orbitBands * ar.bandSpacing);
    expect(w.arena.bandRadius.length).toBe(ar.orbitBands);
    for (let b = 0; b < ar.orbitBands; b++) {
      expect(w.arena.bandRadius[b]).toBeGreaterThan(w.arena.membraneRadius);
      expect(w.arena.bandRadius[b]).toBeLessThan(w.arena.arrivalRadius);
    }
  });

  it('keeps the whole zone (plus wobble and a body radius) clear of obstacles and walls', () => {
    // Orbiters move kinematically and skip collision, so the zone must be open water.
    const w = createMatch(config, 1);
    const a = w.arena;
    const reach = a.arrivalRadius + config.arrival.bandSpacing + config.racer.radius;
    expect(obstacleClearance(a, a.eggX, a.eggY)).toBeGreaterThan(reach);
    expect(a.eggY - reach).toBeGreaterThan(0);
    expect(a.eggX - reach).toBeGreaterThan(0);
  });

  it('derives per-team band capacity from circumference and slot spacing', () => {
    const w = createMatch(config, 1);
    for (let b = 0; b < w.bandCapacity.length; b++) {
      const expected = Math.floor(
        (2 * Math.PI * w.arena.bandRadius[b]) / config.arrival.slotSpacing / 2,
      );
      expect(w.bandCapacity[b]).toBe(expected);
      if (b > 0) expect(w.bandCapacity[b]).toBeGreaterThan(w.bandCapacity[b - 1]);
    }
  });

  it('scales slot spacing with racerScale (more, smaller racers fit in large presets)', () => {
    const small = createMatch(buildMatchConfig('reference', 'scaled', { perTeam: 10 }), 1);
    const large = createMatch(buildMatchConfig('bench10k', 'scaled', { perTeam: 10 }), 1);
    expect(totalCapacity(large)).toBeGreaterThan(totalCapacity(small));
  });
});

describe('orbital entry', () => {
  it('turns a swimmer at the zone edge into an orbiter in the innermost band', () => {
    const w = createMatch(config, 2);
    isolate(w, [0]);
    placeAtZone(w, 0, 0, 1);
    processArrivals(w);
    expect(w.state[0]).toBe(STATE_ORBITING);
    expect(w.orbitBand[0]).toBe(0);
    expect(w.arrivalTick[0]).toBe(w.tick);
    expect(arrivedCount(w, TEAM_BLUE)).toBe(1);
  });

  it('does not teleport: the first orbit steps are small and continuous', () => {
    const w = createMatch(config, 3);
    isolate(w, [0]);
    placeAtZone(w, 0, 1, 0);
    processArrivals(w);
    const maxStep = (config.racer.speedMax / config.sim.tickRate) * 1.5;
    for (let t = 0; t < 90; t++) {
      const x = w.posX[0];
      const y = w.posY[0];
      step(w);
      expect(Math.hypot(w.posX[0] - x, w.posY[0] - y)).toBeLessThan(maxStep);
    }
  });

  it('settles inside its band and stays finite with a unit heading', () => {
    const w = createMatch(config, 4);
    isolate(w, [0, w.perTeam]);
    placeMirrored(w, 0, 0.6, 0.8);
    for (let t = 0; t < 600; t++) step(w);
    const a = w.arena;
    const half = config.arrival.bandSpacing;
    for (const i of [0, w.perTeam]) {
      expect(w.state[i]).toBe(STATE_ORBITING);
      const r = Math.hypot(w.posX[i] - a.eggX, w.posY[i] - a.eggY);
      expect(Math.abs(r - a.bandRadius[w.orbitBand[i]])).toBeLessThan(half);
      expect(Number.isFinite(w.posX[i] + w.posY[i] + w.speed[i])).toBe(true);
      expect(Math.hypot(w.headX[i], w.headY[i])).toBeCloseTo(1, 5);
      expect(w.speed[i]).toBeGreaterThan(0);
    }
  });
});

describe('orbital direction by team', () => {
  it('orbits Cyan clockwise and Amber counter-clockwise on screen (+y down)', () => {
    const w = createMatch(config, 5);
    isolate(w, [0, w.perTeam]);
    placeMirrored(w, 0, 0, 1);
    for (let t = 0; t < 120; t++) step(w);
    const a = w.arena;
    const cross = (i: number): number => {
      const rx = w.prevX[i] - a.eggX;
      const ry = w.prevY[i] - a.eggY;
      const vx = w.posX[i] - w.prevX[i];
      const vy = w.posY[i] - w.prevY[i];
      return rx * vy - ry * vx;
    };
    // With +y down, a positive cross product is a clockwise turn on screen.
    expect(cross(0)).toBeGreaterThan(0);
    expect(cross(w.perTeam)).toBeLessThan(0);
    expect(w.orbitOmega[0]).toBeGreaterThan(0);
    expect(w.orbitOmega[w.perTeam]).toBeLessThan(0);
  });

  it('keeps mirror partners mirrored while orbiting', () => {
    const w = createMatch(config, 6);
    isolate(w, [0, w.perTeam]);
    placeMirrored(w, 0, -0.8, 0.6);
    for (let t = 0; t < 300; t++) step(w);
    expect(w.posX[w.perTeam]).toBeCloseTo(w.arena.width - w.posX[0], 2);
    expect(w.posY[w.perTeam]).toBeCloseTo(w.posY[0], 2);
  });
});

describe('capacity, overflow and fair allocation', () => {
  /** Arrives n Blue and n Red units (mirror partners) in the same tick. */
  function simultaneous(n: number, seed = 7): World {
    const w = createMatch(config, seed);
    const ids: number[] = [];
    for (let i = 0; i < n; i++) ids.push(i, w.perTeam + i);
    isolate(w, ids);
    for (let i = 0; i < n; i++) {
      // Spread around the lower half of the zone (mirror-symmetric).
      const t = (i + 0.5) / n;
      const ux = Math.cos(Math.PI * t);
      const uy = Math.sin(Math.PI * t);
      placeMirrored(w, i, ux, uy);
    }
    processArrivals(w);
    return w;
  }

  it('fills inner bands first and never exceeds any band capacity', () => {
    const w = createMatch(config, 1);
    const n = w.bandCapacity[0] + 3;
    const s = simultaneous(n);
    const bands = config.arrival.orbitBands;
    expect(s.stats.bandFill[TEAM_BLUE * bands + 0]).toBe(s.bandCapacity[0]);
    expect(s.stats.bandFill[TEAM_BLUE * bands + 1]).toBe(3);
    for (let t = 0; t < 2; t++) {
      for (let b = 0; b < bands; b++) {
        expect(s.stats.bandFill[t * bands + b]).toBeLessThanOrEqual(s.bandCapacity[b]);
      }
    }
  });

  it('absorbs overflow once every band is full, and counts it as arrived', () => {
    const probe = createMatch(config, 1);
    const cap = totalCapacity(probe);
    const extra = 25;
    const w = simultaneous(cap + extra);
    for (const team of [TEAM_BLUE, TEAM_RED]) {
      expect(w.stats.orbiting[team]).toBe(cap);
      expect(w.stats.absorbed[team]).toBe(extra);
      expect(arrivedCount(w, team)).toBe(cap + extra);
    }
    let absorbed = 0;
    for (let i = 0; i < w.capacity; i++) {
      if (w.state[i] !== STATE_ABSORBED) continue;
      absorbed++;
      expect(w.speed[i]).toBe(0);
      expect(w.orbitBand[i]).toBe(NO_BAND);
    }
    expect(absorbed).toBe(2 * extra);
    // Absorbed units leave the grid and stop moving.
    const x = Float32Array.from(w.posX);
    step(w);
    expect(w.grid.count).toBe(2 * cap); // alive and not absorbed
    for (let i = 0; i < w.capacity; i++) {
      if (w.state[i] === STATE_ABSORBED) expect(w.posX[i]).toBe(x[i]);
    }
  });

  it('gives both teams identical allocations when they arrive in the same tick', () => {
    const probe = createMatch(config, 1);
    // Exactly one slot short for each team: if Blue (lower IDs, processed
    // first) could take Red's slots, the counts would differ.
    const w = simultaneous(totalCapacity(probe) + 1);
    expect(w.stats.orbiting[TEAM_BLUE]).toBe(w.stats.orbiting[TEAM_RED]);
    expect(w.stats.absorbed[TEAM_BLUE]).toBe(w.stats.absorbed[TEAM_RED]);
    const bands = config.arrival.orbitBands;
    for (let b = 0; b < bands; b++) {
      expect(w.stats.bandFill[TEAM_BLUE * bands + b]).toBe(w.stats.bandFill[TEAM_RED * bands + b]);
    }
    for (let i = 0; i < w.perTeam; i++) {
      expect(w.state[w.perTeam + i]).toBe(w.state[i]);
      expect(w.orbitBand[w.perTeam + i]).toBe(w.orbitBand[i]);
    }
  });

  it("does not let one team's arrivals take the other team's slots", () => {
    const w = createMatch(config, 8);
    const cap = totalCapacity(w);
    const ids: number[] = [];
    for (let i = 0; i < cap + 10; i++) ids.push(i);
    ids.push(w.perTeam);
    isolate(w, ids);
    for (let i = 0; i < cap + 10; i++) {
      const t = (i + 0.5) / (cap + 10);
      placeAtZone(w, i, Math.cos(Math.PI * t), Math.sin(Math.PI * t));
    }
    processArrivals(w);
    expect(w.stats.absorbed[TEAM_BLUE]).toBe(10);
    // Red arrives later and still finds its full share free.
    placeAtZone(w, w.perTeam, -1, 0);
    step(w);
    expect(w.state[w.perTeam]).toBe(STATE_ORBITING);
    expect(w.orbitBand[w.perTeam]).toBe(0);
  });
});

describe('accounting', () => {
  const w = createMatch(buildMatchConfig('reference', 'fixed', { perTeam: 600 }), 9);
  const arrivals = new Int32Array(w.capacity);
  let conserved = true;
  let consistent = true;
  for (let t = 0; t < 70 * w.config.sim.tickRate; t++) {
    const before = Uint8Array.from(w.state);
    step(w);
    for (let i = 0; i < w.capacity; i++) {
      if (before[i] === STATE_SWIMMING && w.state[i] !== STATE_SWIMMING) arrivals[i]++;
      // Arrived units never return to swimming, and orbiters never become absorbed.
      if (before[i] !== STATE_SWIMMING && w.state[i] !== before[i]) consistent = false;
    }
    for (const team of [TEAM_BLUE, TEAM_RED]) {
      const swim = swimmingCount(w, team);
      const orb = w.stats.orbiting[team];
      const abs = w.stats.absorbed[team];
      if (swim + orb + abs !== w.perTeam || arrivedCount(w, team) !== orb + abs) conserved = false;
    }
  }

  it('conserves population: initial = swimming + orbiting + absorbed, arrived = orbiting + absorbed', () => {
    expect(conserved).toBe(true);
  });

  it('records each arrival exactly once (no repeated arrival events)', () => {
    expect(Math.max(...arrivals)).toBe(1);
    expect(consistent).toBe(true);
  });

  it('matches the counters against the per-unit states', () => {
    const counts = [0, 0, 0];
    let teamSwim = 0;
    for (let i = 0; i < w.capacity; i++) {
      counts[w.state[i]]++;
      if (w.team[i] === TEAM_BLUE && w.state[i] === STATE_SWIMMING) teamSwim++;
    }
    expect(counts[STATE_ORBITING]).toBe(w.stats.orbiting[0] + w.stats.orbiting[1]);
    expect(counts[STATE_ABSORBED]).toBe(w.stats.absorbed[0] + w.stats.absorbed[1]);
    expect(teamSwim).toBe(swimmingCount(w, TEAM_BLUE));
    let laneSum = 0;
    for (let s = 0; s < 2 * LANE_COUNT; s++) laneSum += w.stats.arrived[s];
    expect(laneSum).toBe(counts[STATE_ORBITING] + counts[STATE_ABSORBED]);
  });

  it('gets every racer to the zone and keeps orbit positions finite', () => {
    expect(arrivedCount(w, TEAM_BLUE)).toBe(w.perTeam);
    expect(arrivedCount(w, TEAM_RED)).toBe(w.perTeam);
    for (let i = 0; i < w.capacity; i++) {
      expect(Number.isFinite(w.posX[i] + w.posY[i] + w.headX[i] + w.speed[i])).toBe(true);
    }
    expect(w.stats.totalCollisionFallbacks).toBe(0);
  });
});

describe('no interference with incoming swimmers', () => {
  it('excludes orbiting units from separation sampling', () => {
    const w = createMatch(config, 10);
    isolate(w, [0, 1]);
    placeAtZone(w, 0, 0, 1);
    processArrivals(w);
    expect(w.state[0]).toBe(STATE_ORBITING);
    // Swimmer 1 right next to the orbiter, just outside the zone.
    placeUnit(w, 1, w.posX[0] + 3, w.posY[0] + 6, 0, -1, LANE_CHANNEL, 3);
    rebuildGrid(w);
    expect(sampleSeparationNeighbors(w, 1)).toBe(0);
  });

  it('keeps the separation scan bounded when the halo cells are packed with orbiters', () => {
    // Skipped orbiters must still count towards separationCandidateCap.
    const w = createMatch(config, 15);
    const n = 150;
    const ids = [0];
    for (let i = 1; i <= n; i++) ids.push(i);
    isolate(w, ids);
    const a = w.arena;
    for (let i = 1; i <= n; i++) {
      // All orbiters crowded into a small arc at the bottom of the zone.
      const t = (i / n - 0.5) * 0.3;
      placeAtZone(w, i, t, 1);
    }
    processArrivals(w);
    placeUnit(w, 0, a.eggX, a.eggY + a.arrivalRadius + 3, 0, -1, LANE_CHANNEL, 3);
    rebuildGrid(w);
    w.stats.candidatesChecked = 0;
    expect(sampleSeparationNeighbors(w, 0)).toBe(0);
    expect(w.stats.candidatesChecked).toBeLessThanOrEqual(config.racer.separationCandidateCap);
    expect(w.stats.candidatesChecked).toBe(config.racer.separationCandidateCap);
  });

  it('a swimmer heading into a full halo still reaches the zone on schedule', () => {
    const free = createMatch(config, 11);
    const busy = createMatch(config, 11);
    for (const w of [free, busy]) {
      const ids = [0];
      if (w === busy) for (let i = 1; i < 150; i++) ids.push(i);
      isolate(w, ids);
      placeUnit(w, 0, w.arena.eggX, w.arena.eggY + 450, 0, -1, LANE_CHANNEL, 3);
    }
    // Fill the halo in front of the swimmer (busy world only).
    for (let i = 1; i < 150; i++) {
      const t = (i + 0.5) / 150;
      placeAtZone(busy, i, Math.cos(2 * Math.PI * t), Math.sin(2 * Math.PI * t));
    }
    processArrivals(busy);
    const arriveTick = (w: World): number => {
      for (let t = 0; t < 300; t++) {
        step(w);
        if (w.state[0] !== STATE_SWIMMING) return t;
      }
      return -1;
    };
    const a = arriveTick(free);
    const b = arriveTick(busy);
    expect(a).toBeGreaterThan(0);
    expect(b).toBe(a);
  });
});

describe('reproducibility and reuse', () => {
  function run(seed: number, ticks: number): [number, number] {
    const w = createMatch(buildMatchConfig('reference', 'fixed', { perTeam: 200 }), seed);
    for (let t = 0; t < ticks; t++) step(w);
    return [hashWorld(w), hashArrival(w)];
  }

  it('same seed gives identical world and arrival state through orbiting', () => {
    expect(run(12, 900)).toEqual(run(12, 900));
  });

  it('different seeds give different arrival state', () => {
    expect(run(12, 900)[1]).not.toBe(run(13, 900)[1]);
  });

  it('resetMatch clears orbit state and reuses every orbit buffer across 50 resets', () => {
    const cfg = buildMatchConfig('reference', 'fixed', { perTeam: 200 });
    const w = createMatch(cfg, 14);
    const buffers = [w.orbitBand, w.orbitUX, w.orbitR, w.arrivalTick, w.stats.bandFill, w.posX];
    for (let k = 0; k < 50; k++) {
      for (let t = 0; t < 20; t++) step(w);
      resetMatch(w, 14 + k);
    }
    const after = [w.orbitBand, w.orbitUX, w.orbitR, w.arrivalTick, w.stats.bandFill, w.posX];
    after.forEach((b, i) => expect(b).toBe(buffers[i]));
    // After a reset, mid-race state is fully cleared and equals a fresh match.
    for (let t = 0; t < 700; t++) step(w);
    resetMatch(w, 99);
    const fresh = createMatch(cfg, 99);
    expect(hashWorld(w)).toBe(hashWorld(fresh));
    expect(hashArrival(w)).toBe(hashArrival(fresh));
  });
});
