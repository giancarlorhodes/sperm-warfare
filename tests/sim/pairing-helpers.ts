/**
 * Shared fixtures for the F1 failed-Morph pairing tests (A.1.3 Stage 5).
 * Unit-level: units may be placed directly; every order goes through real
 * commands in step() (via the read-only ReleaseObserver, which runs exactly
 * applyCommands + step).
 *
 * FAIL_SITE is tissue-adjacent (Stage 4C fm-cases): a Racer placed there can
 * start a Morph, but its growth is blocked by the tissue, so it stalls and
 * rolls back. OPEN_SITE is open water: the Morph completes.
 */
import { buildMatchConfig, MATCH_RULES } from '../../src/config';
import { LANE_CHANNEL } from '../../src/config/arena';
import {
  createMatch,
  ROLE_BLOCKER,
  type Command,
  type CommandKind,
  type World,
} from '../../src/sim';
import { placeUnit } from '../../bench/scenarios';
import { ReleaseObserver } from '../../bench/trackers';

export const TACTICAL = buildMatchConfig('tactical', 'scaled', { rules: MATCH_RULES });
export const SEED = 20261221;
export const FAIL_SITE: readonly [number, number] = [1935.4, 900];
export const OPEN_SITE: readonly [number, number] = [2000, 1650];
/** Tracked Blue unit. */
export const U = 5;

export interface Fixture {
  readonly w: World;
  readonly obs: ReleaseObserver;
  place(i: number, at: readonly [number, number], mirror?: boolean): void;
  cmd(kind: CommandKind, ids: readonly number[], team?: number, x?: number, y?: number): Command;
  /** One observed step with the given commands. */
  step(cmds?: readonly Command[]): void;
  /** Steps until unit i is no longer morphing (or the step budget ends). */
  settle(i: number, budget?: number): 'rolledBack' | 'completed' | 'pending';
}

export function fixture(seed = SEED, world?: World): Fixture {
  const w = world ?? createMatch(TACTICAL, seed);
  const obs = new ReleaseObserver(w.capacity);
  let seq = 0;
  return {
    w,
    obs,
    place(i, at, mirror = false) {
      placeUnit(w, i, mirror ? w.arena.width - at[0] : at[0], at[1], 0, -1, LANE_CHANNEL, 1);
    },
    cmd(kind, ids, team = 0, x = 0, y = 0) {
      return { tick: w.tick, seq: ++seq, team, kind, ids: Int32Array.from(ids), x, y };
    },
    step(cmds = []) {
      obs.step(w, cmds);
    },
    settle(i, budget = 120) {
      for (let n = 0; n < budget && w.roles.morphing[i] === 1; n++) obs.step(w);
      if (w.roles.morphing[i] === 1) return 'pending';
      return w.roles.role[i] === ROLE_BLOCKER ? 'completed' : 'rolledBack';
    },
  };
}
