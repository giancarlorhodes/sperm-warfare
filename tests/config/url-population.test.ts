import { describe, expect, it } from 'vitest';
import { defaultSettings, settingsFromUrl, settingsToSearch } from '../../src/app/settings';
import { PLAYABLE_PRESETS, type PresetName } from '../../src/config/presets';
import { parseUrlOptions } from '../../src/config/url';

const PRESETS = Object.keys(PLAYABLE_PRESETS) as PresetName[];
const fromUrl = (search: string) => settingsFromUrl(parseUrlOptions(search).options);

describe('population URLs (Phase 1C.1A.2)', () => {
  it.each(PRESETS)('?mode=match&preset=%s selects it and round-trips', (p) => {
    const s = fromUrl(`?mode=match&preset=${p}`);
    expect(s.preset).toBe(p);
    const search = settingsToSearch(s, 'match');
    // Refresh: the canonical URL keeps an explicit non-default population.
    if (p === 'tactical') expect(search).toBe('?mode=match');
    else expect(search).toBe(`?mode=match&preset=${p}`);
    expect(fromUrl(search)).toEqual(s);
  });

  it('defaults to Tactical in both modes when no population is given', () => {
    expect(fromUrl('').preset).toBe('tactical');
    expect(fromUrl('?mode=match').preset).toBe('tactical');
  });

  it.each([
    ['small', '1,000'],
    ['medium', '5,000'],
    ['large', '10,000'],
  ])(
    'legacy preset=%s falls back to Tactical with an explicit warning (never reinterpreted)',
    (key, n) => {
      const r = parseUrlOptions(`?mode=match&preset=${key}`);
      expect(r.options.preset).toBe('tactical');
      expect(r.warnings).toHaveLength(1);
      expect(r.warnings[0]).toContain(`preset=${key} (${n} per army) is no longer playable`);
      expect(r.warnings[0]).toContain('squad | tactical | skirmish | battle');
    },
  );

  it.each(['reference', 'bench5k', 'bench10k', '10', '100', '500', '1000', 'Tactical', ''])(
    'rejects preset=%s (internal, numeric or unknown) with a warning',
    (key) => {
      const r = parseUrlOptions(`?preset=${key}`);
      expect(r.options.preset).toBe('tactical');
      expect(r.warnings).toHaveLength(1);
    },
  );
});

describe('mode-specific speed defaults', () => {
  it('match starts at 0.5x and simulation at 1x; Restore Defaults follows the mode', () => {
    expect(defaultSettings('match').speed).toBe(0.5);
    expect(defaultSettings('simulation').speed).toBe(1);
    expect(defaultSettings('match').preset).toBe('tactical');
    expect(fromUrl('?mode=match').speed).toBe(0.5);
    expect(fromUrl('').speed).toBe(1);
  });

  it('an explicit URL speed overrides the mode default and survives a refresh', () => {
    for (const mode of ['match', 'simulation'] as const) {
      const prefix = mode === 'match' ? '?mode=match&' : '?';
      for (const sp of ['0.25', '1', '2']) {
        const s = fromUrl(`${prefix}speed=${sp}`);
        expect(s.speed).toBe(Number(sp));
        const search = settingsToSearch(s, mode);
        expect(fromUrl(search)).toEqual(s);
      }
    }
    expect(settingsToSearch({ ...defaultSettings('match'), speed: 0.25 }, 'match')).toBe(
      '?mode=match&speed=0.25',
    );
    // 1x is the simulation default but not the match default, so a match keeps it.
    expect(settingsToSearch({ ...defaultSettings('match'), speed: 1 }, 'match')).toBe(
      '?mode=match&speed=1',
    );
  });
});
