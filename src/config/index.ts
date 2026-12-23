import { ARENA } from './arena';
import { ARRIVAL, type ArrivalConfig } from './arrival';
import { DEFAULT_PRESET, DEFAULT_SIZING, PRESETS, type PresetName, type Sizing } from './presets';
import { RACER, RACER_SCALED_KEYS, type RacerConfig } from './racer';
import { SIM } from './sim';

/** Everything createMatch needs. Pure data: safe to pass to tests, benches and workers. */
export interface MatchConfig {
  readonly arena: typeof ARENA;
  /** Demonstration arrival zone and orbit bands (not a victory rule). */
  readonly arrival: ArrivalConfig;
  readonly racer: RacerConfig;
  readonly sim: typeof SIM;
  readonly perTeam: number;
  readonly preset: PresetName;
  readonly sizing: Sizing;
  readonly racerScale: number;
}

/** Builds a match configuration from a preset, applying racerScale when sizing is 'scaled'. */
export function buildMatchConfig(
  preset: PresetName = DEFAULT_PRESET,
  sizing: Sizing = DEFAULT_SIZING,
  overrides: { perTeam?: number } = {},
): MatchConfig {
  const def = PRESETS[preset];
  const scale = sizing === 'scaled' ? def.racerScale : 1;
  const racer = { ...RACER } as { -readonly [K in keyof RacerConfig]: number };
  for (const key of RACER_SCALED_KEYS) racer[key] = RACER[key] * scale;
  return {
    arena: ARENA,
    arrival: ARRIVAL,
    racer,
    sim: SIM,
    perTeam: overrides.perTeam ?? def.perTeam,
    preset,
    sizing,
    racerScale: scale,
  };
}

export { ARENA } from './arena';
export { ARRIVAL } from './arrival';
export { PRESETS } from './presets';
export { RACER } from './racer';
export { LOOP, SIM } from './sim';
