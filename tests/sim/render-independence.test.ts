import { describe, expect, it } from 'vitest';
import { buildMatchConfig } from '../../src/config';
import { RENDER } from '../../src/config/render';
import { createMatch, hashWorld, step } from '../../src/sim';

function run300(): number {
  const config = buildMatchConfig('reference');
  const w = createMatch(config, config.sim.defaultSeed);
  for (let t = 0; t < 300; t++) step(w);
  return hashWorld(w);
}

describe('simulation is independent of rendering settings', () => {
  it('pins the default-seed state after 300 ticks (Phase 1B.2 behaviour, unchanged in 1B.3 and 1B.4: pre-arrival navigation)', () => {
    expect(run300()).toMatchInlineSnapshot(`1866876105`);
  });

  it('gives the same result whatever the render quality or visual scale', () => {
    const before = run300();
    const r = RENDER as unknown as { quality: string; swimmer: { visualScale: number } };
    const quality = r.quality;
    const scale = r.swimmer.visualScale;
    try {
      r.quality = 'low';
      r.swimmer.visualScale = 1.9;
      expect(run300()).toBe(before);
    } finally {
      r.quality = quality;
      r.swimmer.visualScale = scale;
    }
  });

  it('does not put any rendering values into the match configuration', () => {
    const keys = Object.keys(buildMatchConfig('reference'));
    // 'arrival' (1B.4) is simulation config: the demonstration orbit bands.
    // 'rules' and 'orders' (1C.1) are simulation config: match policy and Move orders.
    // 'roles' (1C.1A.3) is simulation config: Blocker, Hold and anti-lockdown tuning.
    expect(keys.sort()).toEqual(
      [
        'arena',
        'arrival',
        'orders',
        'perTeam',
        'preset',
        'racer',
        'racerScale',
        'roles',
        'rules',
        'sim',
        'sizing',
      ].sort(),
    );
  });
});
