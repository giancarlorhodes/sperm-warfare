import { describe, expect, it } from 'vitest';
import { buildUrlSearch, defaultUrlOptions, parseUrlOptions } from '../../src/config/url';
import { defaultSettings, settingsToSearch } from '../../src/app/settings';

describe('mode URL parameter', () => {
  it('defaults to the simulation and accepts sim | match', () => {
    expect(parseUrlOptions('').options.mode).toBe('simulation');
    expect(parseUrlOptions('?mode=sim').options.mode).toBe('simulation');
    expect(parseUrlOptions('?mode=match').options.mode).toBe('match');
  });

  it('rejects other values with one warning', () => {
    const r = parseUrlOptions('?mode=battle');
    expect(r.options.mode).toBe('simulation');
    expect(r.warnings.length).toBe(1);
  });

  it('ignores autorestart in a match, with a warning', () => {
    const r = parseUrlOptions('?mode=match&autorestart=false');
    expect(r.options.autoRestart).toBeNull();
    expect(r.warnings.length).toBe(1);
  });

  it('round-trips through the canonical query string', () => {
    const o = { ...defaultUrlOptions(), mode: 'match' as const };
    expect(buildUrlSearch(o, defaultUrlOptions())).toBe('?mode=match');
    // Phase 1C.1A.2: each mode is compared with its own defaults (match: 0.5x).
    expect(settingsToSearch(defaultSettings('match'), 'match')).toBe('?mode=match');
    expect(settingsToSearch(defaultSettings())).toBe('');
  });
});
