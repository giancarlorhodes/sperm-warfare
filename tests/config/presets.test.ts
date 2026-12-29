import { describe, expect, it } from 'vitest';
import { buildMatchConfig } from '../../src/config';
import { formatSpeed, PLAYBACK_SPEEDS } from '../../src/config/demo';
import {
  DEFAULT_PRESET,
  INTERNAL_POPULATIONS,
  isPresetName,
  LEGACY_PRESETS,
  PLAYABLE_PRESETS,
  POPULATIONS,
  PRESET_NAMES,
} from '../../src/config/presets';
import { RENDER } from '../../src/config/render';

describe('playable population presets (Phase 1C.1A.2)', () => {
  it('are exactly Squad 10, Tactical 100, Skirmish 200 and Battle 500 per army, in that order', () => {
    expect(Object.keys(PLAYABLE_PRESETS)).toEqual(['squad', 'tactical', 'skirmish', 'battle']);
    expect(Object.values(PLAYABLE_PRESETS).map((p) => p.perTeam)).toEqual([10, 100, 200, 500]);
    expect(Object.values(PRESET_NAMES)).toEqual(['Squad', 'Tactical', 'Skirmish', 'Battle']);
  });

  it('keep the default physical size (racerScale 1): only the number of swimmers changes', () => {
    const ref = buildMatchConfig('reference', 'scaled');
    for (const p of Object.keys(PLAYABLE_PRESETS) as (keyof typeof PLAYABLE_PRESETS)[]) {
      expect(PLAYABLE_PRESETS[p].racerScale).toBe(1);
      const c = buildMatchConfig(p, 'scaled');
      expect(c.racer).toEqual(ref.racer);
      expect(c.perTeam * 2).toBe(PLAYABLE_PRESETS[p].perTeam * 2);
    }
  });

  it('default to Tactical (100 per army, 200 in total)', () => {
    expect(DEFAULT_PRESET).toBe('tactical');
    expect(PLAYABLE_PRESETS[DEFAULT_PRESET].perTeam * 2).toBe(200);
  });

  it('have a render-only display scale each, larger for smaller armies', () => {
    const s = RENDER.presetDisplayScale;
    expect(Object.keys(s)).toEqual(Object.keys(PLAYABLE_PRESETS));
    expect(s.squad).toBeGreaterThan(s.tactical);
    expect(s.tactical).toBeGreaterThan(s.skirmish);
    expect(s.skirmish).toBeGreaterThan(s.battle);
    expect(s.battle).toBeGreaterThanOrEqual(1);
  });
});

describe('internal regression and benchmark populations', () => {
  it('keep the historical numbers (reference = the former 1,000-per-army default)', () => {
    expect(INTERNAL_POPULATIONS).toEqual({
      reference: { perTeam: 1000, racerScale: 1 },
      bench5k: { perTeam: 5000, racerScale: 0.6 },
      bench10k: { perTeam: 10000, racerScale: 0.45 },
    });
    expect(buildMatchConfig('reference').perTeam).toBe(1000);
  });

  it('are separate from the playable set (never playable, but buildable for tests)', () => {
    for (const k of Object.keys(INTERNAL_POPULATIONS)) {
      expect(isPresetName(k)).toBe(false);
      expect(Object.hasOwn(POPULATIONS, k)).toBe(true);
    }
    for (const k of Object.keys(LEGACY_PRESETS)) expect(isPresetName(k)).toBe(false);
    expect(isPresetName('__proto__')).toBe(false);
    expect(isPresetName('toString')).toBe(false);
  });
});

describe('playback speeds', () => {
  it('offers four playback speeds', () => {
    expect([...PLAYBACK_SPEEDS]).toEqual([0.25, 0.5, 1, 2]);
    expect(PLAYBACK_SPEEDS.map(formatSpeed)).toEqual(['0.25×', '0.5×', '1×', '2×']);
  });
});
