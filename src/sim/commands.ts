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
 *
 * Phase 1C.1A.3 adds CMD_MORPH (Racer -> Blocker, see roles.ts) and CMD_HOLD
 * (station-keep at the current position, see orders.ts). Their per-unit
 * rejections (capacity, already, keep-out, cooldown) are counted by reason in
 * world.roles; a command whose every unit is rejected counts as rejected.
 * Each applied Morph/Hold command also leaves one record in the outcome ring
 * (world.roles.cmd*, read with findCommandOutcome): the authoritative result
 * the app shows as "confirmed". The simulation never reads that ring.
 */
import { TEAM_COUNT } from './arena';
import { applyHold, applyMove, applyResume } from './orders';
import { applyMorph } from './roles';
import { OUTCOME_INVALID, REJECT_COUNT, RESULT_NONE, STATE_SWIMMING, type World } from './world';

export const CMD_MOVE = 1;
export const CMD_RESUME = 2;
/** Convert the selected Racers to Blockers (partial acceptance up to the cap). */
export const CMD_MORPH = 3;
/** Hold position for roles.hold.seconds. */
export const CMD_HOLD = 4;
export type CommandKind = typeof CMD_MOVE | typeof CMD_RESUME | typeof CMD_MORPH | typeof CMD_HOLD;

export interface Command {
  /** Tick at which the command is applied (the world.tick value before that step). */
  readonly tick: number;
  /** Deterministic ordering within a tick (strictly increasing per match). */
  readonly seq: number;
  readonly team: number;
  readonly kind: CommandKind;
  /** Unit IDs (stable array indices). */
  readonly ids: Int32Array;
  /** Move destination in world units (ignored by every other kind). */
  readonly x: number;
  readonly y: number;
}

export const NO_COMMANDS: readonly Command[] = [];

const rejectBefore = new Int32Array(REJECT_COUNT);

/** Writes the outcome of one applied Morph/Hold command into the ring. */
function recordOutcome(world: World, cmd: Command, requested: number, accepted: number): void {
  const r = world.roles;
  const size = r.cmdSeq.length;
  if (size === 0) return;
  const slot = r.cmdWritten % size;
  r.cmdSeq[slot] = cmd.seq;
  r.cmdTeam[slot] = cmd.team;
  r.cmdKind[slot] = cmd.kind;
  r.cmdTick[slot] = world.tick;
  r.cmdRequested[slot] = requested;
  r.cmdAccepted[slot] = accepted;
  const rej = cmd.kind === CMD_MORPH ? r.morphRejected : r.holdRejected;
  const base = cmd.team * REJECT_COUNT;
  for (let k = 0; k < REJECT_COUNT; k++) {
    r.cmdRejected[slot * REJECT_COUNT + k] = rej[base + k] - rejectBefore[k];
  }
  r.cmdWritten++;
}

/**
 * Ring slot holding the outcome of the Morph/Hold command (team, seq), or -1
 * if it has not been applied yet, was never a role command, or has been
 * evicted by newer records (never another command's record). The ring is
 * cleared on reset, so a restarted match never matches an earlier match.
 */
export function findCommandOutcome(world: World, team: number, seq: number): number {
  const r = world.roles;
  const size = r.cmdSeq.length;
  const held = Math.min(r.cmdWritten, size);
  for (let k = 1; k <= held; k++) {
    const slot = (r.cmdWritten - k) % size;
    if (r.cmdSeq[slot] === seq && r.cmdTeam[slot] === team) return slot;
  }
  return -1;
}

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
  if (
    cmd.kind !== CMD_MOVE &&
    cmd.kind !== CMD_RESUME &&
    cmd.kind !== CMD_MORPH &&
    cmd.kind !== CMD_HOLD
  ) {
    return false;
  }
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
  const role = cmd.kind === CMD_MORPH || cmd.kind === CMD_HOLD;
  if (role) {
    const rej = cmd.kind === CMD_MORPH ? world.roles.morphRejected : world.roles.holdRejected;
    for (let k = 0; k < REJECT_COUNT; k++) rejectBefore[k] = rej[cmd.team * REJECT_COUNT + k];
  }
  if (n === 0) {
    if (role) recordOutcome(world, cmd, 0, 0);
    return false;
  }
  // applyMove reuses scratchIds for sorting, so hand it a stable copy of the IDs.
  const ids = valid.slice(0, n);
  if (cmd.kind === CMD_RESUME) {
    applyResume(world, ids, n);
    return true;
  }
  if (role) {
    const accepted =
      cmd.kind === CMD_MORPH
        ? applyMorph(world, ids, n, cmd.team)
        : applyHold(world, ids, n, cmd.team);
    recordOutcome(world, cmd, n, accepted);
    return accepted > 0;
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
