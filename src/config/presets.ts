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
export type PresetName = 'tactical' | 'small' | 'medium' | 'large';
export type Sizing = 'scaled' | 'fixed';

export interface PresetDef {
  readonly perTeam: number;
  readonly racerScale: number;
}

/**
 * Key order is the display order (ascending population). 'tactical' (Phase
 * 1C.1A.1) keeps the default body size and physics (racerScale 1): only the
 * number of swimmers changes, for learning the controls and following
 * individuals. Its sprites can be drawn larger (RENDER.presetDisplayScale,
 * rendering only; collision radii are unchanged).
 */
export const PRESETS: Readonly<Record<PresetName, PresetDef>> = {
  tactical: { perTeam: 100, racerScale: 1 },
  small: { perTeam: 1000, racerScale: 1 },
  medium: { perTeam: 5000, racerScale: 0.6 },
  large: { perTeam: 10000, racerScale: 0.45 },
};

export const DEFAULT_PRESET: PresetName = 'small';
export const DEFAULT_SIZING: Sizing = 'scaled';
