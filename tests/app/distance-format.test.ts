import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { formatDistance } from '../../src/app/distance-format';
import { membraneDistance, nearestToMembrane } from '../../src/app/race-feedback';
import { summarizeResult } from '../../src/app/result-summary';
import { RESULT_RED, TEAM_BLUE } from '../../src/sim';
import { play } from '../gameplay/helpers';

describe('shared distance formatter (HUD and result summary)', () => {
  it('shows a positive distance below 1 wu as "<1 wu", never "0 wu"', () => {
    expect(formatDistance(0.0168586)).toBe('<1 wu');
    expect(formatDistance(0.4)).toBe('<1 wu');
    expect(formatDistance(0.6)).toBe('<1 wu'); // would round to 1
    expect(formatDistance(0.999)).toBe('<1 wu');
    expect(formatDistance(Number.MIN_VALUE)).toBe('<1 wu');
  });

  it('keeps "0 wu" for contact only, and rounds with separators from 1 wu', () => {
    expect(formatDistance(0)).toBe('0 wu');
    expect(formatDistance(-3)).toBe('0 wu');
    expect(formatDistance(Number.NaN)).toBe('0 wu');
    expect(formatDistance(1)).toBe('1 wu');
    expect(formatDistance(1.4)).toBe('1 wu');
    expect(formatDistance(37.5)).toBe('38 wu');
    expect(formatDistance(1042.2)).toBe('1,042 wu');
  });

  it('regression: seed 1 untouched, the nearest Cyan swimmer 0.0169 wu away reads "<1 wu" in the result', () => {
    const r = play(1);
    expect(r.world.match.result).toBe(RESULT_RED);
    const v = summarizeResult(r.world, TEAM_BLUE, 0, true)!;
    const line = v.lines.find((l) => l.startsWith('Nearest Cyan swimmer'))!;
    expect(line).toBe(
      'Nearest Cyan swimmer at the finish: <1 wu from the membrane (straight line).',
    );
    // The underlying distance is positive but below one world unit.
    const d = membraneDistance(r.world, nearestToMembrane(r.world, TEAM_BLUE));
    expect(d).toBeGreaterThan(0);
    expect(d).toBeLessThan(1);
  });

  it('the HUD formats its "Nearest to egg" distance only through the shared formatter', () => {
    const hud = readFileSync(new URL('../../src/ui/hud.ts', import.meta.url), 'utf8');
    expect(hud).toContain("import { formatDistance } from '../app/distance-format';");
    expect(hud).toMatch(/setText\(e\.near, formatDistance\(nd\)\)/);
    // No ad-hoc "N wu" formatting left in the HUD.
    expect(hud).not.toMatch(/\} wu`/);
  });
});
