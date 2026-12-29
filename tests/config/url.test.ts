import { describe, expect, it } from 'vitest';
import { defaultUrlOptions, parseSeed, parseUrlOptions } from '../../src/config/url';

describe('URL parameters', () => {
  it('defaults with no parameters and no warnings', () => {
    expect(parseUrlOptions('')).toEqual({ options: defaultUrlOptions(), warnings: [] });
  });

  // Phase 1C.1A.2: exactly the four playable presets (legacy keys: see url-population.test.ts).
  it.each([
    ['squad', 'squad'],
    ['tactical', 'tactical'],
    ['skirmish', 'skirmish'],
    ['battle', 'battle'],
  ])('accepts preset=%s', (value, preset) => {
    const r = parseUrlOptions(`?preset=${value}`);
    expect(r.options.preset).toBe(preset);
    expect(r.warnings).toEqual([]);
  });

  it('accepts every supported value, combined', () => {
    const r = parseUrlOptions(
      '?preset=squad&seed=42&quality=high&speed=1&debug=lanes&autorestart=false',
    );
    expect(r.warnings).toEqual([]);
    expect(r.options).toEqual({
      mode: 'simulation', // 1C.1: the mode parameter (default simulation)
      preset: 'squad',
      seed: 42,
      quality: 'high',
      speed: 1,
      showLanes: true,
      showStats: false,
      autoRestart: false,
    });
  });

  it.each(['0.25', '0.5', '1', '2'])('accepts speed=%s', (s) => {
    expect(parseUrlOptions(`?speed=${s}`).options.speed).toBe(Number(s));
  });

  it('accepts quality=low, debug=lanes,stats and autorestart=true', () => {
    const r = parseUrlOptions('?quality=low&debug=lanes,stats&autorestart=true');
    expect(r.options.quality).toBe('low');
    expect(r.options.showLanes).toBe(true);
    expect(r.options.showStats).toBe(true);
    expect(r.options.autoRestart).toBe(true);
    expect(r.warnings).toEqual([]);
  });

  it.each([
    ['preset=huge', 'preset'],
    ['preset=100000', 'preset'],
    ['preset=__proto__', 'preset'],
    ['preset=toString', 'preset'],
    ['seed=-1', 'seed'],
    ['seed=4294967296', 'seed'],
    ['seed=99999999999999', 'seed'],
    ['seed=1e5', 'seed'],
    ['seed=0x10', 'seed'],
    ['seed=12.5', 'seed'],
    ['seed=', 'seed'],
    ['quality=ultra', 'quality'],
    ['speed=0.1', 'speed'],
    ['speed=0.10', 'speed'],
    ['speed=3', 'speed'],
    ['speed=0', 'speed'],
    ['speed=-1', 'speed'],
    ['speed=1x', 'speed'],
    ['speed=Infinity', 'speed'],
    ['debug=everything', 'debug'],
    ['autorestart=yes', 'autorestart'],
  ])('rejects %s and falls back to the default with a warning', (query, key) => {
    const r = parseUrlOptions(`?${query}`);
    // Every rejected value leaves the options exactly at their defaults.
    expect(r.options).toEqual(defaultUrlOptions());
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toContain(key);
  });

  it('never allows arbitrary population sizes (only the three presets)', () => {
    const r = parseUrlOptions('?perTeam=1000000&count=99999999&population=5');
    expect(r.options).toEqual(defaultUrlOptions());
    expect(r.warnings).toHaveLength(3);
  });

  it('keeps valid values when others are invalid', () => {
    const r = parseUrlOptions('?preset=skirmish&seed=abc&quality=low');
    expect(r.options.preset).toBe('skirmish');
    expect(r.options.seed).toBeNull();
    expect(r.options.quality).toBe('low');
    expect(r.warnings).toHaveLength(1);
  });

  it('validates seeds as unsigned 32-bit decimal integers', () => {
    expect(parseSeed('0')).toBe(0);
    expect(parseSeed('4294967295')).toBe(4294967295);
    expect(parseSeed(' 42 ')).toBe(42);
    expect(parseSeed('4294967296')).toBeNull();
    expect(parseSeed('-5')).toBeNull();
    expect(parseSeed('')).toBeNull();
    expect(parseSeed('1.0')).toBeNull();
  });
});

describe('tactical preset URL (Phase 1C.1A.1)', () => {
  it('round-trips ?preset=tactical and still rejects free-form populations', () => {
    expect(parseUrlOptions('?preset=tactical&mode=match').options.preset).toBe('tactical');
    const r = parseUrlOptions('?preset=100');
    expect(r.options.preset).toBe('tactical'); // the default since Phase 1C.1A.2
    expect(r.warnings.length).toBe(1);
  });
});
