/**
 * F1 failed-Morph pairing (Phase 1C.1A.3, Checkpoint A.1.3 Stage 5).
 *
 * A unit's Hold is PAIRED with its Morph when both were ACCEPTED for that unit
 * in the same tick (either order) with no accepted Move or Resume for the unit
 * in between. If a paired Morph later rolls back, the Hold is released through
 * the ordinary order lifecycle (step.ts onRollback -> finishOrder), so the
 * failed unit races again. A successful Morph keeps its Hold; Holds accepted on
 * another tick than the Morph are independent and never released here.
 *
 * Same-tick pairing is a simulation rule. It does not prove that the player
 * meant the two commands as one combined action (for example, commands queued
 * while paused all land on the same tick).
 *
 * Only commands actually applied to the unit call these functions (after
 * per-unit acceptance), so rejected, invalid or inapplicable commands never
 * create, break or reset a pair. An accepted Move or Resume clears only the
 * bits pending so far: a later Morph + Hold in the same tick can still pair.
 *
 * State lives in world.orders (per world, preallocated): pairTick / pairBits
 * are within-tick scratch (lazily reset when pairTick !== world.tick, so no
 * scan) and `paired` is the persistent, hashed flag. O(1) per accepted unit.
 */
import { ORDER_HOLD, type World } from './world';

/** pairBits: a Morph was accepted for the unit this tick. */
export const PAIR_MORPH = 1;
/** pairBits: a Hold was accepted for the unit this tick. */
export const PAIR_HOLD = 2;

function touch(world: World, i: number, bit: number): void {
  const o = world.orders;
  const bits = (o.pairTick[i] === world.tick ? o.pairBits[i] : 0) | bit;
  o.pairTick[i] = world.tick;
  o.pairBits[i] = bits;
  if (
    bits === (PAIR_MORPH | PAIR_HOLD) &&
    o.order[i] === ORDER_HOLD &&
    world.roles.morphing[i] === 1
  ) {
    o.paired[i] = 1;
  }
}

/** A Morph was accepted for unit i (roles.ts applyMorph). */
export function notePairMorph(world: World, i: number): void {
  touch(world, i, PAIR_MORPH);
}

/** A Hold was accepted for unit i (orders.ts applyHold): a new Hold starts unpaired. */
export function notePairHold(world: World, i: number): void {
  world.orders.paired[i] = 0;
  touch(world, i, PAIR_HOLD);
}

/**
 * An accepted Move or Resume changed unit i's order: whatever was pending this
 * tick can no longer pair (a later Morph + Hold in the same tick still can).
 * Ending a Hold also clears `paired` (orders.ts detach).
 */
export function breakPendingPair(world: World, i: number): void {
  const o = world.orders;
  if (o.pairTick[i] === world.tick) o.pairBits[i] = 0;
}
