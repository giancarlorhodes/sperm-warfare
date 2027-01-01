/**
 * Player Hold filter (HD-2; app layer, read-only).
 *
 * H may only ever reach COMPLETED, active, own Blockers: role Blocker, not
 * morphing, body on, alive, swimming, own team. Units already holding, on
 * cooldown, or claimed by a pending Hold, Morph or cancelling Move/Resume in
 * the queue are skipped too, with a reason. The simulation still validates
 * every ID (keep-out, cooldown, already holding) and stays authoritative.
 *
 * `claims` must be a FRESH copy of the queue state (MatchController
 * .pendingClaims), never stale prediction scratch.
 */
import { CLAIM_COOLDOWN, CLAIM_HOLD, CLAIM_MORPH } from '../../app/match-controller';
import { ORDER_HOLD, ROLE_BLOCKER, STATE_SWIMMING, type World } from '../../sim';

export interface HoldFilter {
  /** Ascending IDs to send in CMD_HOLD (a new array). */
  readonly ids: Int32Array;
  /** Selected IDs considered. */
  readonly selected: number;
  readonly racers: number;
  readonly transforming: number;
  /** Racers with a Morph waiting in the queue (paused). */
  readonly morphQueued: number;
  readonly holding: number;
  /** Already claimed by a Hold waiting in the queue. */
  readonly holdQueued: number;
  readonly cooldown: number;
  /** Not swimming (orbiting / absorbed), dead, or not on the player's team. */
  readonly inactive: number;
  /** Smallest remaining Hold among skipped holding units (ticks), or -1. */
  readonly holdLeftTicks: number;
  /** Smallest remaining cooldown among skipped cooling units (ticks; -1: none, 0: unknown, queued). */
  readonly cooldownLeftTicks: number;
}

export function filterPlayerHold(
  world: World,
  selected: Int32Array,
  team: number,
  claims: Uint8Array,
): HoldFilter {
  const r = world.roles;
  const o = world.orders;
  const tick = world.tick;
  const keep = new Int32Array(selected.length);
  let n = 0;
  let racers = 0;
  let transforming = 0;
  let morphQueued = 0;
  let holding = 0;
  let holdQueued = 0;
  let cooldown = 0;
  let inactive = 0;
  let holdLeft = -1;
  let coolLeft = -1;
  for (let k = 0; k < selected.length; k++) {
    const i = selected[k];
    if (i < 0 || i >= world.capacity) {
      inactive++;
      continue;
    }
    if (world.team[i] !== team || world.alive[i] === 0 || world.state[i] !== STATE_SWIMMING) {
      inactive++;
      continue;
    }
    const c = claims[i];
    if ((c & CLAIM_MORPH) !== 0) {
      morphQueued++;
      continue;
    }
    if (r.morphing[i] === 1) {
      transforming++;
      continue;
    }
    if (r.role[i] !== ROLE_BLOCKER || r.body[i] !== 1) {
      // Racers, including rolled-back units (Racer is the only other role).
      racers++;
      continue;
    }
    if ((c & CLAIM_HOLD) !== 0) {
      holdQueued++;
      continue;
    }
    if (o.order[i] === ORDER_HOLD && (c & CLAIM_COOLDOWN) === 0) {
      holding++;
      const left = o.holdUntil[i] - tick;
      if (holdLeft < 0 || left < holdLeft) holdLeft = left;
      continue;
    }
    if ((c & CLAIM_COOLDOWN) !== 0) {
      // A queued Move / Resume will release its Hold: the cooldown starts then.
      cooldown++;
      if (coolLeft < 0) coolLeft = 0;
      continue;
    }
    if (tick < o.holdCooldownUntil[i]) {
      cooldown++;
      const left = o.holdCooldownUntil[i] - tick;
      if (coolLeft <= 0 || left < coolLeft) coolLeft = left;
      continue;
    }
    keep[n++] = i;
  }
  const ids = keep.slice(0, n);
  ids.sort();
  return {
    ids,
    selected: selected.length,
    racers,
    transforming,
    morphQueued,
    holding,
    holdQueued,
    cooldown,
    inactive,
    holdLeftTicks: holdLeft,
    cooldownLeftTicks: coolLeft,
  };
}
