/**
 * Commands: the only way player (or, later, AI) intent enters the simulation.
 *
 * step(world, commands) applies, BEFORE anything else in the tick, every
 * command whose tick equals world.tick, in ascending seq order (ties: array
 * order). Later commands therefore supersede earlier ones for the same units.
 * Commands for other ticks are ignored and counted as rejected (the app-side
 * queue stamps them with the next tick to run).
 *
 * Validation: commands are rejected when the rules disallow them, the match is
 * decided, the team is unknown or a Move target is not a finite point that can
 * be projected into open water. Individual IDs are dropped (counted as
 * OUTCOME_INVALID) if out of range, of another team (so a command can never
 * order enemy units), dead or not swimming. IDs are normalised in place
 * (ascending, unique); the app already issues them that way.
 */
import { TEAM_COUNT } from './arena';
import { applyMove, applyResume } from './orders';
import { OUTCOME_INVALID, RESULT_NONE, STATE_SWIMMING, type World } from './world';

export const CMD_MOVE = 1;
export const CMD_RESUME = 2;
export type CommandKind = typeof CMD_MOVE | typeof CMD_RESUME;

export interface Command {
  /** Tick at which the command is applied (the world.tick value before that step). */
  readonly tick: number;
  /** Deterministic ordering within a tick (strictly increasing per match). */
  readonly seq: number;
  readonly team: number;
  readonly kind: CommandKind;
  /** Unit IDs (stable array indices). */
  readonly ids: Int32Array;
  /** Move destination in world units (ignored for CMD_RESUME). */
  readonly x: number;
  readonly y: number;
}

export const NO_COMMANDS: readonly Command[] = [];

/** Sorts ids ascending and removes duplicates in place. Returns the unique count. */
export function normalizeIds(ids: Int32Array): number {
  let sorted = true;
  for (let k = 1; k < ids.length; k++) {
    if (ids[k] <= ids[k - 1]) {
      sorted = false;
      break;
    }
  }
  if (sorted) return ids.length;
  ids.sort();
  let n = 0;
  for (let k = 0; k < ids.length; k++) {
    if (n === 0 || ids[k] !== ids[n - 1]) ids[n++] = ids[k];
  }
  return n;
}

/** Applies one command. Returns true if it changed any order. */
function applyCommand(world: World, cmd: Command): boolean {
  const o = world.orders;
  if (!world.config.rules.commands || world.match.result !== RESULT_NONE) return false;
  if (cmd.team < 0 || cmd.team >= TEAM_COUNT || (cmd.team | 0) !== cmd.team) return false;
  if (cmd.kind !== CMD_MOVE && cmd.kind !== CMD_RESUME) return false;
  if (cmd.kind === CMD_MOVE && (!Number.isFinite(cmd.x) || !Number.isFinite(cmd.y))) return false;

  // Validate IDs into scratch (keeps order: normalised ascending).
  const total = normalizeIds(cmd.ids);
  const valid = o.scratchIds;
  let n = 0;
  for (let k = 0; k < total; k++) {
    const i = cmd.ids[k];
    const ok =
      i >= 0 &&
      i < world.capacity &&
      world.team[i] === cmd.team &&
      world.alive[i] === 1 &&
      world.state[i] === STATE_SWIMMING &&
      n < valid.length;
    if (ok) valid[n++] = i;
    else o.outcomes[OUTCOME_INVALID]++;
  }
  if (n === 0) return false;
  // applyMove reuses scratchIds for sorting, so hand it a stable copy of the IDs.
  const ids = valid.slice(0, n);
  if (cmd.kind === CMD_RESUME) {
    applyResume(world, ids, n);
    return true;
  }
  return applyMove(world, ids, n, cmd.team, cmd.seq, cmd.x, cmd.y);
}

/** Applies this tick's commands in ascending seq order (no allocation besides validated ID copies). */
export function applyCommands(world: World, commands: readonly Command[]): void {
  const o = world.orders;
  let lastSeq = -Infinity;
  let lastIndex = -1;
  for (let done = 0; done < commands.length; done++) {
    // Next command in (seq, index) order.
    let pick = -1;
    for (let k = 0; k < commands.length; k++) {
      const s = commands[k].seq;
      if (s < lastSeq || (s === lastSeq && k <= lastIndex)) continue;
      if (pick < 0 || s < commands[pick].seq) pick = k;
    }
    if (pick < 0) break;
    lastSeq = commands[pick].seq;
    lastIndex = pick;
    const cmd = commands[pick];
    if (cmd.tick !== world.tick) {
      o.commandsRejected++;
      continue;
    }
    if (applyCommand(world, cmd)) o.commandsApplied++;
    else o.commandsRejected++;
  }
}
