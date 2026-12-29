/**
 * Demonstration settings: a plain value object edited as a draft in the
 * settings panel and applied (or cancelled) as a whole. Pure, so the
 * apply/cancel rules are unit-tested without a DOM.
 */
import { DEFAULT_SPEED, DEMO, type PlaybackSpeed } from '../config/demo';
import { INPUT } from '../config/input';
import { DEFAULT_PRESET, type PresetName } from '../config/presets';
import { RENDER, type RenderQualityName } from '../config/render';
import { SIM } from '../config/sim';
import { buildUrlSearch, defaultUrlOptions, type AppMode, type UrlOptions } from '../config/url';

export interface DemoSettings {
  readonly preset: PresetName;
  readonly quality: RenderQualityName;
  readonly speed: PlaybackSpeed;
  readonly autoRestart: boolean;
  readonly seed: number;
  readonly showLanes: boolean;
  readonly showStats: boolean;
  /** Player match: chevrons on each army's swimmer nearest to the egg (not part of the URL). */
  readonly showNearest: boolean;
}

/** Default playback speed per mode: a player match starts slower (INPUT.matchSpeed). */
export function defaultSpeed(mode: AppMode): PlaybackSpeed {
  return mode === 'match' ? (INPUT.matchSpeed as PlaybackSpeed) : DEFAULT_SPEED;
}

/** Defaults for a mode (Restore Defaults): Tactical in both modes; match 0.5x, simulation 1x. */
export function defaultSettings(mode: AppMode = 'simulation'): DemoSettings {
  return {
    preset: DEFAULT_PRESET,
    quality: RENDER.quality,
    speed: defaultSpeed(mode),
    autoRestart: DEMO.autoRestart,
    seed: SIM.defaultSeed,
    showLanes: RENDER.debug.showLanes,
    showStats: false,
    showNearest: true,
  };
}

/** Initial settings from validated URL options (missing values use the defaults). */
export function settingsFromUrl(url: UrlOptions): DemoSettings {
  const d = defaultSettings(url.mode);
  return {
    preset: url.preset,
    quality: url.quality ?? d.quality,
    speed: url.speed ?? d.speed,
    autoRestart: url.autoRestart ?? d.autoRestart,
    seed: url.seed ?? d.seed,
    showLanes: url.showLanes,
    showStats: url.showStats,
    showNearest: d.showNearest,
  };
}

/** What applying a draft requires. */
export interface SettingsChange {
  /** Population changed: a new world (capacity) and new swarm particles. */
  readonly rebuildPopulation: boolean;
  /** Quality changed: rebuild the visual layers (the simulation keeps running). */
  readonly rebuildQuality: boolean;
  /** The match restarts (population or seed changed). */
  readonly restart: boolean;
  /** Anything changed at all. */
  readonly any: boolean;
}

export function diffSettings(current: DemoSettings, next: DemoSettings): SettingsChange {
  const rebuildPopulation = current.preset !== next.preset;
  const restart = rebuildPopulation || current.seed !== next.seed;
  const rebuildQuality = current.quality !== next.quality;
  const any = (Object.keys(next) as (keyof DemoSettings)[]).some((k) => current[k] !== next[k]);
  return { rebuildPopulation, rebuildQuality, restart, any };
}

/** Settings that restart the simulation when changed (shown in the panel). */
export const RESTARTING_SETTINGS: readonly (keyof DemoSettings)[] = ['preset', 'seed'];

/** Shareable query string for the current settings (defaults omitted). */
export function settingsToSearch(s: DemoSettings, mode: AppMode = 'simulation'): string {
  const d = defaultSettings(mode);
  const toUrl = (x: DemoSettings, m: AppMode): UrlOptions => ({
    mode: m,
    preset: x.preset,
    seed: x.seed,
    quality: x.quality,
    speed: x.speed,
    showLanes: x.showLanes,
    showStats: x.showStats,
    autoRestart: x.autoRestart,
  });
  const url = toUrl(s, mode);
  // A player match never restarts automatically, so the flag is not part of its URL.
  if (mode === 'match') url.autoRestart = null;
  return buildUrlSearch(url, { ...defaultUrlOptions(), ...toUrl(d, 'simulation') });
}
