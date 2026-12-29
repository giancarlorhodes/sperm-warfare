import { describe, expect, it } from 'vitest';
import { keyAction, RESERVED_KEYS, type KeyInput } from '../../src/app/keys';
import {
  defaultSettings,
  diffSettings,
  RESTARTING_SETTINGS,
  settingsFromUrl,
  settingsToSearch,
} from '../../src/app/settings';
import { SIM } from '../../src/config/sim';
import { parseUrlOptions } from '../../src/config/url';

describe('settings defaults', () => {
  it('default to Tactical (100 per army), HIGH, 1x, auto-restart on, the default seed, overlays off', () => {
    expect(defaultSettings()).toEqual({
      preset: 'tactical',
      quality: 'high',
      speed: 1,
      autoRestart: true,
      seed: SIM.defaultSeed,
      showLanes: false,
      showStats: false,
      showNearest: true,
    });
  });

  it('build from validated URL options', () => {
    const s = settingsFromUrl(
      parseUrlOptions('?preset=battle&seed=42&quality=low&speed=0.5&autorestart=false&debug=lanes')
        .options,
    );
    expect(s).toEqual({
      preset: 'battle',
      quality: 'low',
      speed: 0.5,
      autoRestart: false,
      seed: 42,
      showLanes: true,
      showStats: false,
      showNearest: true,
    });
  });
});

describe('applying and cancelling settings', () => {
  const cur = defaultSettings();

  it('cancelling (applying an unchanged draft) changes nothing', () => {
    const c = diffSettings(cur, { ...cur });
    expect(c).toEqual({
      any: false,
      restart: false,
      rebuildPopulation: false,
      rebuildQuality: false,
    });
  });

  it('a population change rebuilds the world and restarts', () => {
    const c = diffSettings(cur, { ...cur, preset: 'skirmish' });
    expect(c.rebuildPopulation).toBe(true);
    expect(c.restart).toBe(true);
  });

  it('a seed change restarts without rebuilding', () => {
    const c = diffSettings(cur, { ...cur, seed: 5 });
    expect(c.restart).toBe(true);
    expect(c.rebuildPopulation).toBe(false);
    expect(c.rebuildQuality).toBe(false);
  });

  it('quality rebuilds the visuals but does not restart the simulation', () => {
    const c = diffSettings(cur, { ...cur, quality: 'low' });
    expect(c.rebuildQuality).toBe(true);
    expect(c.restart).toBe(false);
  });

  it.each([
    ['speed', 2],
    ['autoRestart', false],
    ['showLanes', true],
    ['showStats', true],
  ] as const)('%s applies live without a restart', (key, value) => {
    const c = diffSettings(cur, { ...cur, [key]: value });
    expect(c.any).toBe(true);
    expect(c.restart).toBe(false);
    expect(c.rebuildQuality).toBe(false);
  });

  it('labels exactly the settings that restart', () => {
    expect([...RESTARTING_SETTINGS].sort()).toEqual(['preset', 'seed']);
  });
});

describe('shareable URL', () => {
  it('omits defaults', () => {
    expect(settingsToSearch(defaultSettings())).toBe('');
  });

  it('round-trips every setting through the validated parser', () => {
    const s = {
      ...defaultSettings(),
      preset: 'skirmish' as const,
      seed: 4294967295,
      quality: 'low' as const,
      speed: 0.25 as const,
      autoRestart: false,
      showLanes: true,
      showStats: true,
    };
    const search = settingsToSearch(s);
    const parsed = parseUrlOptions(search);
    expect(parsed.warnings).toEqual([]);
    expect(settingsFromUrl(parsed.options)).toEqual(s);
  });
});

describe('keyboard shortcuts', () => {
  const key = (code: string, extra: Partial<KeyInput> = {}): KeyInput => ({
    key: code.startsWith('Key') ? code.slice(3).toLowerCase() : code === 'Space' ? ' ' : code,
    code,
    repeat: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    ...extra,
  });

  it('maps the documented keys', () => {
    expect(keyAction(key('Space'))).toBe('togglePause');
    expect(keyAction(key('KeyR'))).toBe('restart');
    expect(keyAction(key('KeyN'))).toBe('newSeed');
    expect(keyAction(key('KeyD'))).toBe('toggleDebug');
    expect(keyAction(key('KeyS'))).toBe('toggleSettings');
    expect(keyAction(key('KeyF'))).toBe('toggleFullscreen');
    expect(keyAction(key('Escape'))).toBe('close');
    expect(keyAction({ ...key('Slash'), key: '?' })).toBe('toggleHelp');
  });

  it('ignores auto-repeat so holding a key toggles once', () => {
    expect(keyAction(key('Space', { repeat: true }))).toBeNull();
    expect(keyAction(key('KeyR', { repeat: true }))).toBeNull();
  });

  it('ignores shortcuts while typing in a settings field (Escape still closes)', () => {
    for (const tag of ['INPUT', 'TEXTAREA', 'SELECT']) {
      expect(keyAction(key('KeyR', { targetTag: tag }))).toBeNull();
      expect(keyAction(key('Space', { targetTag: tag }))).toBeNull();
      expect(keyAction(key('Escape', { targetTag: tag }))).toBe('close');
    }
    expect(keyAction(key('KeyN', { targetEditable: true }))).toBeNull();
  });

  it('lets Space press a focused button instead of toggling pause (keyboard accessibility)', () => {
    expect(keyAction(key('Space', { targetTag: 'BUTTON' }))).toBeNull();
    expect(keyAction(key('Space', { targetTag: 'A' }))).toBeNull();
    expect(keyAction(key('Space', { targetTag: 'BODY' }))).toBe('togglePause');
    expect(keyAction(key('Space', { targetTag: 'CANVAS' }))).toBe('togglePause');
    // Letter shortcuts still work while a button has focus.
    expect(keyAction(key('KeyR', { targetTag: 'BUTTON' }))).toBe('restart');
  });

  it('leaves browser shortcuts (Ctrl/Cmd/Alt) alone', () => {
    expect(keyAction(key('KeyR', { ctrlKey: true }))).toBeNull();
    expect(keyAction(key('KeyR', { metaKey: true }))).toBeNull();
    expect(keyAction(key('KeyD', { altKey: true }))).toBeNull();
  });

  // Phase 1C.1 (approved): H moved from help to a reserved future Hold key in
  // both modes; help is `?`. A now resumes autonomy in a player match.
  it('reserves H for Hold in both modes (help is ?)', () => {
    expect(RESERVED_KEYS).toContain('KeyH');
    expect(keyAction(key('KeyH'))).toBeNull();
    expect(keyAction(key('KeyH'), 'match')).toBeNull();
    expect(keyAction({ ...key('Slash'), key: '?' }, 'match')).toBe('toggleHelp');
  });

  it('maps the player-match keys', () => {
    expect(keyAction(key('KeyA'), 'match')).toBe('resumeAutonomy');
    expect(keyAction(key('KeyA'))).toBeNull();
    expect(keyAction(key('KeyA', { ctrlKey: true }), 'match')).toBe('selectAll');
    expect(keyAction(key('KeyA', { metaKey: true }), 'match')).toBe('selectAll');
    expect(keyAction(key('Space'), 'match')).toBe('togglePause');
    expect(keyAction(key('KeyR'), 'match')).toBe('restart');
    expect(keyAction(key('KeyN'), 'match')).toBeNull();
    expect(keyAction(key('Escape'), 'match')).toBe('close');
  });

  it('never captures Ctrl+A while typing or outside a match', () => {
    expect(keyAction(key('KeyA', { ctrlKey: true }))).toBeNull();
    expect(keyAction(key('KeyA', { ctrlKey: true, targetTag: 'INPUT' }), 'match')).toBeNull();
    expect(keyAction(key('KeyA', { ctrlKey: true, targetEditable: true }), 'match')).toBeNull();
    expect(keyAction(key('KeyA', { ctrlKey: true, repeat: true }), 'match')).toBeNull();
    expect(keyAction(key('KeyA', { ctrlKey: true, altKey: true }), 'match')).toBeNull();
    expect(keyAction(key('KeyA', { targetTag: 'INPUT' }), 'match')).toBeNull();
  });
});
