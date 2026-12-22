/**
 * Population presets. Counts are per army.
 *
 * sizing:
 * - 'scaled': racer body, radii (and later separation radius and grid cell)
 *   are multiplied by racerScale so large armies fit the arena. Used for
 *   visual play.
 * - 'fixed': dimensions stay at scale 1.0 for like-for-like performance
 *   comparison between population sizes. Used by benchmarks.
 */
export type PresetName = 'small' | 'medium' | 'large';
export type Sizing = 'scaled' | 'fixed';

export interface PresetDef {
  readonly perTeam: number;
  readonly racerScale: number;
}

export const PRESETS: Readonly<Record<PresetName, PresetDef>> = {
  small: { perTeam: 1000, racerScale: 1 },
  medium: { perTeam: 5000, racerScale: 0.6 },
  large: { perTeam: 10000, racerScale: 0.45 },
};

export const DEFAULT_PRESET: PresetName = 'small';
export const DEFAULT_SIZING: Sizing = 'scaled';
