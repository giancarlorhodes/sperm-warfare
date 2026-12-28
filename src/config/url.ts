/**
 * Validated URL parameters (pure; no DOM). Every value is checked against a
 * closed set or range; anything invalid falls back to the default and
 * produces a warning. Population can only be chosen through the fixed
 * presets, so a URL can never request an unbounded allocation.
 *
 *   ?preset=tactical|small|medium|large   population per army (100 / 1k / 5k / 10k)
 *   ?seed=0..4294967295          decimal digits only
 *   ?quality=high|low
 *   ?speed=0.25|0.5|1|2
 *   ?debug=lanes,stats           comma-separated
 *   ?autorestart=true|false     (simulation mode only)
 *   ?mode=sim|match              autonomous simulation (default) or player match
 */
import { DEFAULT_SPEED, MAX_SEED, PLAYBACK_SPEEDS, type PlaybackSpeed } from './demo';
import { DEFAULT_PRESET, PRESETS, type PresetName } from './presets';
import type { RenderQualityName } from './render';

export type AppMode = 'simulation' | 'match';

export interface UrlOptions {
  mode: AppMode;
  preset: PresetName;
  /** null = use the default seed. */
  seed: number | null;
  quality: RenderQualityName | null;
  speed: PlaybackSpeed;
  showLanes: boolean;
  showStats: boolean;
  autoRestart: boolean | null;
}

export interface ParsedUrl {
  readonly options: UrlOptions;
  /** One concise message per rejected parameter. */
  readonly warnings: string[];
}

const KNOWN = new Set(['mode', 'preset', 'seed', 'quality', 'speed', 'debug', 'autorestart']);

export function defaultUrlOptions(): UrlOptions {
  return {
    mode: 'simulation',
    preset: DEFAULT_PRESET,
    seed: null,
    quality: null,
    speed: DEFAULT_SPEED,
    showLanes: false,
    showStats: false,
    autoRestart: null,
  };
}

/** Parses a seed: decimal digits only, 0..MAX_SEED. Returns null if invalid. */
export function parseSeed(text: string): number | null {
  const t = text.trim();
  if (!/^\d{1,10}$/.test(t)) return null;
  const n = Number(t);
  return n <= MAX_SEED ? n : null;
}

export function parseUrlOptions(search: string): ParsedUrl {
  const options = defaultUrlOptions();
  const warnings: string[] = [];
  const params = new URLSearchParams(search);
  const reject = (key: string, value: string, expected: string): void => {
    warnings.push(`Ignoring ${key}=${JSON.stringify(value)} (expected ${expected}).`);
  };

  for (const key of new Set(params.keys())) {
    if (!KNOWN.has(key)) warnings.push(`Ignoring unknown parameter "${key}".`);
  }

  const mode = params.get('mode');
  if (mode !== null) {
    if (mode === 'sim' || mode === 'match') options.mode = mode === 'sim' ? 'simulation' : 'match';
    else reject('mode', mode, 'sim | match');
  }

  const preset = params.get('preset');
  if (preset !== null) {
    if (Object.hasOwn(PRESETS, preset)) options.preset = preset as PresetName;
    else reject('preset', preset, Object.keys(PRESETS).join(' | '));
  }

  const seed = params.get('seed');
  if (seed !== null) {
    const n = parseSeed(seed);
    if (n === null) reject('seed', seed, `an integer 0..${MAX_SEED}`);
    else options.seed = n;
  }

  const quality = params.get('quality');
  if (quality !== null) {
    if (quality === 'high' || quality === 'low') options.quality = quality;
    else reject('quality', quality, 'high | low');
  }

  const speed = params.get('speed');
  if (speed !== null) {
    const n = /^\d+(\.\d+)?$/.test(speed) ? Number(speed) : NaN;
    const match = PLAYBACK_SPEEDS.find((s) => s === n);
    if (match !== undefined) options.speed = match;
    else reject('speed', speed, PLAYBACK_SPEEDS.join(' | '));
  }

  const debug = params.get('debug');
  if (debug !== null) {
    for (const part of debug.split(',')) {
      if (part === 'lanes') options.showLanes = true;
      else if (part === 'stats') options.showStats = true;
      else reject('debug', part, 'lanes | stats');
    }
  }

  const auto = params.get('autorestart');
  if (auto !== null) {
    if (options.mode === 'match') {
      warnings.push('Ignoring autorestart (a player match never restarts automatically).');
    } else if (auto === 'true' || auto === 'false') options.autoRestart = auto === 'true';
    else reject('autorestart', auto, 'true | false');
  }

  return { options, warnings };
}

/** Builds a canonical query string; parameters equal to `defaults` are omitted. */
export function buildUrlSearch(options: UrlOptions, defaults: UrlOptions): string {
  const p = new URLSearchParams();
  if (options.mode !== defaults.mode) p.set('mode', options.mode === 'match' ? 'match' : 'sim');
  if (options.preset !== defaults.preset) p.set('preset', options.preset);
  if (options.seed !== null && options.seed !== defaults.seed) p.set('seed', String(options.seed));
  if (options.quality !== null && options.quality !== defaults.quality) {
    p.set('quality', options.quality);
  }
  if (options.speed !== defaults.speed) p.set('speed', String(options.speed));
  const debug = [options.showLanes ? 'lanes' : '', options.showStats ? 'stats' : '']
    .filter(Boolean)
    .join(',');
  if (debug) p.set('debug', debug);
  if (options.autoRestart !== null && options.autoRestart !== defaults.autoRestart) {
    p.set('autorestart', String(options.autoRestart));
  }
  const s = p.toString().replace(/%2C/g, ',');
  return s ? `?${s}` : '';
}
