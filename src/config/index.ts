import { ARENA } from './arena';
import { DEFAULT_PRESET, DEFAULT_SIZING, PRESETS, type PresetName, type Sizing } from './presets';
import { RACER, type RacerConfig } from './racer';
import { SIM } from './sim';

/** Everything createMatch needs. Pure data: safe to pass to tests, benches and workers. */
export interface MatchConfig {
  readonly arena: typeof ARENA;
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
  const racer: RacerConfig = {
    length: RACER.length * scale,
    headLength: RACER.headLength * scale,
    headWidth: RACER.headWidth * scale,
    radius: RACER.radius * scale,
  };
  return {
    arena: ARENA,
    racer,
    sim: SIM,
    perTeam: overrides.perTeam ?? def.perTeam,
    preset,
    sizing,
    racerScale: scale,
  };
}

export { ARENA } from './arena';
export { PRESETS } from './presets';
export { RACER } from './racer';
export { SIM } from './sim';
