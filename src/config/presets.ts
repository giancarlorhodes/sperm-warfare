/**
 * Populations. Counts are per army.
 *
 * Two closed sets (Phase 1C.1A.2):
 * - PLAYABLE_PRESETS: the only populations a player can choose (Settings, URL,
 *   Restore Defaults, HUD, playtest form). All keep racerScale 1: changing the
 *   population changes the number of swimmers, never their physical abilities.
 * - INTERNAL_POPULATIONS: regression and benchmark configurations, reachable
 *   only from tests and benches. `reference` is the historical 1,000-per-army
 *   population behind the pinned hashes and the G1–G3 gameplay gate;
 *   `bench5k` / `bench10k` keep the large-scale benchmarks.
 *
 * sizing:
 * - 'scaled': racer body, radii (and later separation radius and grid cell)
 *   are multiplied by racerScale so large armies fit the arena. Used for
 *   visual play.
 * - 'fixed': dimensions stay at scale 1.0 for like-for-like performance
 *   comparison between population sizes. Used by benchmarks.
 */
export type PresetName = 'squad' | 'tactical' | 'skirmish' | 'battle';
export type InternalPopulation = 'reference' | 'bench5k' | 'bench10k';
export type PopulationName = PresetName | InternalPopulation;
export type Sizing = 'scaled' | 'fixed';

export interface PresetDef {
  readonly perTeam: number;
  readonly racerScale: number;
}

/** Playable presets. Key order is the display order (ascending population). */
export const PLAYABLE_PRESETS: Readonly<Record<PresetName, PresetDef>> = {
  squad: { perTeam: 10, racerScale: 1 },
  tactical: { perTeam: 100, racerScale: 1 },
  skirmish: { perTeam: 200, racerScale: 1 },
  battle: { perTeam: 500, racerScale: 1 },
};

/** Display names for the playable presets ("100 · Tactical"). */
export const PRESET_NAMES: Readonly<Record<PresetName, string>> = {
  squad: 'Squad',
  tactical: 'Tactical',
  skirmish: 'Skirmish',
  battle: 'Battle',
};

/**
 * Internal regression / benchmark populations (never shown to players).
 * The numbers are identical to the pre-1C.1A.2 'small', 'medium' and 'large'.
 */
export const INTERNAL_POPULATIONS: Readonly<Record<InternalPopulation, PresetDef>> = {
  reference: { perTeam: 1000, racerScale: 1 },
  bench5k: { perTeam: 5000, racerScale: 0.6 },
  bench10k: { perTeam: 10000, racerScale: 0.45 },
};

/** Every population, for buildMatchConfig only. */
export const POPULATIONS: Readonly<Record<PopulationName, PresetDef>> = {
  ...PLAYABLE_PRESETS,
  ...INTERNAL_POPULATIONS,
};

/** Default playable population in both modes. */
export const DEFAULT_PRESET: PresetName = 'tactical';
export const DEFAULT_SIZING: Sizing = 'scaled';

/**
 * Population keys used before Phase 1C.1A.2. They are never reinterpreted as a
 * different size: a URL carrying one falls back to DEFAULT_PRESET with a warning.
 */
export const LEGACY_PRESETS: Readonly<Record<string, number>> = {
  small: 1000,
  medium: 5000,
  large: 10000,
};

export function isPresetName(value: string): value is PresetName {
  return Object.hasOwn(PLAYABLE_PRESETS, value);
}
