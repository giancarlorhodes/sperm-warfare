import { ARENA } from './arena';
import { ARRIVAL, type ArrivalConfig } from './arrival';
import { DEFAULT_SIZING, POPULATIONS, type PopulationName, type Sizing } from './presets';
import { RACER, RACER_SCALED_KEYS, type RacerConfig } from './racer';
import { ROLES, type RolesConfig } from './roles';
import { ORDERS, SIM_RULES, type MatchRules, type OrdersConfig } from './rules';
import { SIM } from './sim';

/** Everything createMatch needs. Pure data: safe to pass to tests, benches and workers. */
export interface MatchConfig {
  readonly arena: typeof ARENA;
  /** Demonstration arrival zone and orbit bands (not a victory rule). */
  readonly arrival: ArrivalConfig;
  /** Simulation mode (demo arrival, no commands) or player match (competitive). */
  readonly rules: MatchRules;
  readonly orders: OrdersConfig;
  readonly racer: RacerConfig;
  /** Specialist roles and the Hold order (Phase 1C.1A.3). */
  readonly roles: RolesConfig;
  readonly sim: typeof SIM;
  readonly perTeam: number;
  readonly preset: PopulationName;
  readonly sizing: Sizing;
  readonly racerScale: number;
}

/**
 * Builds a match configuration from a population, applying racerScale when
 * sizing is 'scaled'. The population is required (Phase 1C.1A.2): historical
 * regressions name 'reference' explicitly instead of relying on a default.
 */
export function buildMatchConfig(
  preset: PopulationName,
  sizing: Sizing = DEFAULT_SIZING,
  overrides: { perTeam?: number; rules?: MatchRules; roles?: RolesConfig } = {},
): MatchConfig {
  const def = POPULATIONS[preset];
  const scale = sizing === 'scaled' ? def.racerScale : 1;
  const racer = { ...RACER } as { -readonly [K in keyof RacerConfig]: number };
  for (const key of RACER_SCALED_KEYS) racer[key] = RACER[key] * scale;
  return {
    arena: ARENA,
    arrival: ARRIVAL,
    rules: overrides.rules ?? SIM_RULES,
    orders: ORDERS,
    racer,
    roles: overrides.roles ?? ROLES,
    sim: SIM,
    perTeam: overrides.perTeam ?? def.perTeam,
    preset,
    sizing,
    racerScale: scale,
  };
}

export { ARENA } from './arena';
export { ARRIVAL } from './arrival';
export { INTERNAL_POPULATIONS, PLAYABLE_PRESETS, POPULATIONS } from './presets';
export { RACER } from './racer';
export { ROLES, type RolesConfig } from './roles';
export { MATCH_RULES, ORDERS, SIM_RULES, type MatchRules } from './rules';
export { LOOP, SIM, TANGENT_TIE_EPSILON } from './sim';
