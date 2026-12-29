import { describe, expect, it } from 'vitest';
import { LANE_CHANNEL, LANE_FLANK } from '../../src/config/arena';
import { buildMatchConfig, type MatchConfig } from '../../src/config';
import {
  createMatch,
  hashWorld,
  isClear,
  resetMatch,
  STATE_SWIMMING,
  TEAM_BLUE,
  TEAM_RED,
  type World,
} from '../../src/sim';

const SEED = 12345;
const config = buildMatchConfig('reference');

function inRect(world: World, i: number, team: number): boolean {
  const s = world.arena.spawn[team];
  return (
    world.posX[i] >= s.x0 && world.posX[i] <= s.x1 && world.posY[i] >= s.y0 && world.posY[i] <= s.y1
  );
}

describe('createMatch: population', () => {
  const world = createMatch(config, SEED);

  it('creates 1,000 racers per army by default with matching capacity', () => {
    expect(world.perTeam).toBe(1000);
    expect(world.capacity).toBe(2000);
    expect(world.posX.length).toBe(2000);
  });

  it('lays out teams by ID: Blue [0, n), Red [n, 2n)', () => {
    for (let i = 0; i < world.capacity; i++) {
      expect(world.team[i]).toBe(i < world.perTeam ? TEAM_BLUE : TEAM_RED);
    }
  });

  it('starts every unit alive, swimming, at waypoint 0, tick 0', () => {
    expect(world.tick).toBe(0);
    for (let i = 0; i < world.capacity; i++) {
      expect(world.alive[i]).toBe(1);
      expect(world.state[i]).toBe(STATE_SWIMMING);
      expect(world.waypoint[i]).toBe(0);
    }
  });

  it('splits each army exactly 50/50 between channel and flank', () => {
    for (const team of [TEAM_BLUE, TEAM_RED]) {
      let channel = 0;
      let flank = 0;
      for (let i = 0; i < world.capacity; i++) {
        if (world.team[i] !== team) continue;
        if (world.lane[i] === LANE_CHANNEL) channel++;
        else if (world.lane[i] === LANE_FLANK) flank++;
      }
      expect(channel).toBe(500);
      expect(flank).toBe(500);
    }
  });

  it('spawns every unit inside its team region, inside the arena and clear of obstacles', () => {
    const r = config.racer.radius;
    for (let i = 0; i < world.capacity; i++) {
      expect(inRect(world, i, world.team[i])).toBe(true);
      expect(isClear(world.arena, world.posX[i], world.posY[i], r)).toBe(true);
    }
  });

  it('gives every unit a finite unit-length heading and finite state', () => {
    for (let i = 0; i < world.capacity; i++) {
      const len = Math.hypot(world.headX[i], world.headY[i]);
      expect(len).toBeCloseTo(1, 5);
      for (const v of [
        world.posX[i],
        world.posY[i],
        world.headX[i],
        world.headY[i],
        world.speed[i],
      ]) {
        expect(Number.isFinite(v)).toBe(true);
      }
    }
  });

  it('initialises previous-tick state equal to current state', () => {
    expect(Array.from(world.prevX)).toEqual(Array.from(world.posX));
    expect(Array.from(world.prevY)).toEqual(Array.from(world.posY));
    expect(Array.from(world.prevHeadX)).toEqual(Array.from(world.headX));
    expect(Array.from(world.prevHeadY)).toEqual(Array.from(world.headY));
  });
});

describe('createMatch: mirror fairness', () => {
  const world = createMatch(config, SEED);
  const n = world.perTeam;
  const W = world.arena.width;

  it('makes Red unit n+i the exact mirror image of Blue unit i', () => {
    for (let i = 0; i < n; i++) {
      const j = n + i;
      expect(world.posX[j]).toBe(Math.fround(W - world.posX[i]));
      expect(world.posY[j]).toBe(world.posY[i]);
      expect(world.headX[j]).toBe(-world.headX[i]);
      expect(world.headY[j]).toBe(world.headY[i]);
      expect(world.lane[j]).toBe(world.lane[i]);
      expect(world.laneOffset[j]).toBe(-world.laneOffset[i]);
      expect(world.noiseKey[j]).toBe(world.noiseKey[i]);
    }
  });

  it('sends the leftmost units of Blue mostly to the (left) flank', () => {
    let leftFlank = 0;
    let leftTotal = 0;
    const s = world.arena.spawn[TEAM_BLUE];
    const third = s.x0 + (s.x1 - s.x0) / 3;
    for (let i = 0; i < n; i++) {
      if (world.posX[i] < third) {
        leftTotal++;
        if (world.lane[i] === LANE_FLANK) leftFlank++;
      }
    }
    expect(leftFlank / leftTotal).toBeGreaterThan(0.8);
  });
});

describe('determinism', () => {
  it('produces an identical state hash for the same config and seed', () => {
    expect(hashWorld(createMatch(config, SEED))).toBe(hashWorld(createMatch(config, SEED)));
  });

  it('produces a different state for a different seed', () => {
    expect(hashWorld(createMatch(config, SEED + 1))).not.toBe(hashWorld(createMatch(config, SEED)));
  });

  it('pins the default-seed hash so accidental spawn changes are caught', () => {
    // Update deliberately (and say why in the change summary) if spawning is intentionally changed.
    expect(hashWorld(createMatch(config, config.sim.defaultSeed))).toMatchInlineSnapshot(
      `1073235744`,
    );
  });
});

describe('resetMatch', () => {
  it('reuses every buffer across 50 restarts and matches a fresh match', () => {
    const world = createMatch(config, SEED);
    const buffers = [world.posX, world.posY, world.headX, world.lane, world.noiseKey, world.team];
    for (let k = 1; k <= 50; k++) resetMatch(world, SEED + k);
    expect([world.posX, world.posY, world.headX, world.lane, world.noiseKey, world.team]).toEqual(
      buffers,
    );
    buffers.forEach((b, idx) =>
      expect(b).toBe(
        [world.posX, world.posY, world.headX, world.lane, world.noiseKey, world.team][idx],
      ),
    );
    expect(hashWorld(world)).toBe(hashWorld(createMatch(config, SEED + 50)));
  });

  it('restores the exact initial state for the same seed', () => {
    const world = createMatch(config, SEED);
    const initial = hashWorld(world);
    resetMatch(world, SEED + 7);
    resetMatch(world, SEED);
    expect(hashWorld(world)).toBe(initial);
  });
});

describe('population presets', () => {
  it.each([
    ['bench5k', 5000],
    ['bench10k', 10000],
  ] as const)('spawns %s (%i per army) cleanly with scaled sizing', (preset, perTeam) => {
    const cfg: MatchConfig = buildMatchConfig(preset, 'scaled');
    const world = createMatch(cfg, SEED);
    expect(world.capacity).toBe(perTeam * 2);
    for (let i = 0; i < world.capacity; i++) {
      expect(isClear(world.arena, world.posX[i], world.posY[i], cfg.racer.radius)).toBe(true);
    }
  });

  it('spawns large (10k per army) with fixed sizing for benchmarks', () => {
    const world = createMatch(buildMatchConfig('bench10k', 'fixed'), SEED);
    expect(world.capacity).toBe(20000);
  });

  it('throws a clear error when the spawn region overlaps an obstacle', () => {
    const base = buildMatchConfig('reference');
    const bad: MatchConfig = {
      ...base,
      arena: { ...base.arena, blueSpawn: { x0: 1300, y0: 1100, x1: 1320, y1: 1120 } },
    };
    expect(() => createMatch(bad, SEED)).toThrow(/spawn/i);
  });
});
