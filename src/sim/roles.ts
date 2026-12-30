/**
 * Specialist roles (Phase 1C.1A.3): Racer -> Blocker morphing.
 *
 * A morph is a ROLE transition, independent of the unit's order:
 * - Acceptance (CMD_MORPH, applied at the start of a tick) marks the unit
 *   morphing and immediately reserves one slot of the team's specialist cap.
 *   A morphing unit can no longer win (victory.ts). Already-morphing units and
 *   Blockers are ignored, so repeated requests never double-reserve.
 * - Partial acceptance: if more Racers are requested than slots remain, the
 *   Racers FARTHEST from the egg are converted first (leaders stay Racers);
 *   ties use a hash of the mirror-pair index, never raw ID or team, so the
 *   rule is mirror-invariant and independent of selection order.
 * - Acceptance needs the FULL Blocker body to fit outside the egg keep-out
 *   ring (decision U4), so growth can never push a body into it.
 * - Progress (updateMorphs, once per tick): the body grows linearly from the
 *   Racer to the Blocker radius over morphSeconds, but only when the grown body
 *   is clear of tissue AND of the keep-out ring; otherwise the tick stalls.
 *   Neighbouring swimmers are pushed aside gradually by sim/contacts.ts.
 * - Failure: after morphStallTicks consecutive stalls the unit rolls back to a
 *   Racer at the Racer radius (always clear: clearance is monotonic in radius),
 *   releasing its slot. Its role change is stamped with the step index
 *   (roleChangeStep), so it cannot score in that step (endpoint or swept);
 *   if it lies inside the egg contact circle it cannot score until a step
 *   ends with it outside (contactBlocked).
 *
 * Keep-out invariant (A2/FC1): after every step every body satisfies, on its
 * stored Float32 position, dist(centre, egg) >= keepOutRadius + radius. Bodies
 * are projected to that ring plus blocker.keepOutMargin whenever they come
 * within half the margin (see projectFromKeepOut).
 * - Completion: role becomes BLOCKER permanently.
 * Pausing freezes progress (it is counted in ticks); results freeze everything.
 */
import { isClear } from './arena';
import { queryRadius, rebuildGrid } from './grid';
import { fnv1a, fnv1aU32, FNV_OFFSET_BASIS, hash32 } from './hash';
import { notePairMorph } from './pairing';
import { contactRadius } from './victory';
import {
  ENC_NONE,
  ORDER_NONE,
  REJECT_ALREADY,
  REJECT_CAPACITY,
  REJECT_COUNT,
  REJECT_KEEPOUT,
  ROLE_BLOCKER,
  ROLE_RACER,
  STATE_SWIMMING,
  type World,
} from './world';

/**
 * True if specialist s physically obstructs unit j during step `stepIndex`
 * (otherwise the pair is soft). Anti-lockdown passes are the step window
 * [passFrom, passUntil): a pass granted at the end of step t is active for
 * steps t+1 ... t+passTicks exactly and NOT for step t itself, so an audit of
 * step t after step() sees the obstruction that step actually ran with
 * (FC-G). Inside step() the step index is world.tick; after step() it is
 * world.tick - 1.
 */
export function obstructsAt(world: World, s: number, j: number, stepIndex: number): boolean {
  if (world.roles.body[j] === 1) return true;
  const r = world.roles;
  if (r.passUntil[j] > stepIndex && r.passFrom[j] <= stepIndex) return false;
  return world.team[s] !== world.team[j] || world.config.roles.blocker.obstructsFriendly;
}

/** Specialist cap per team: floor(perTeam * capFraction), always leaving minRacers Racers. */
export function blockerCap(world: World): number {
  const b = world.config.roles.blocker;
  const byFraction = Math.floor(world.perTeam * b.capFraction + 1e-9);
  return Math.max(0, Math.min(byFraction, world.perTeam - b.minRacers));
}

/** Specialist slots a team still has (Blockers and morphing units both count). */
export function blockerSlotsLeft(world: World, team: number): number {
  const r = world.roles;
  return Math.max(0, blockerCap(world) - r.blockers[team] - r.morphingCount[team]);
}

/** Radius of the egg keep-out ring that Blockers and morphing units must stay outside. */
export function keepOutRadius(world: World): number {
  return world.arena.membraneRadius + world.config.roles.blocker.eggKeepOut;
}

/** Full Blocker body radius. */
export function blockerRadius(world: World): number {
  return world.config.racer.radius * world.config.roles.blocker.radiusScale;
}

/** True if a specialist body at (x, y) with radius r overlaps the keep-out ring. */
export function inKeepOut(world: World, x: number, y: number, r: number): boolean {
  const dx = x - world.arena.eggX;
  const dy = y - world.arena.eggY;
  const k = keepOutRadius(world) + r;
  return dx * dx + dy * dy < k * k;
}

/**
 * True if a body of radius r at (x, y) is safely outside the ring: at least
 * half the Float32 safety margin beyond it (see ROLES.blocker.keepOutMargin).
 * Every body position satisfying this also satisfies the strict invariant
 * after it is stored as Float32.
 */
export function keepOutClear(world: World, x: number, y: number, r: number): boolean {
  const dx = x - world.arena.eggX;
  const dy = y - world.arena.eggY;
  const k = keepOutRadius(world) + r + world.config.roles.blocker.keepOutMargin * 0.5;
  return dx * dx + dy * dy >= k * k;
}

/** Morph acceptance (U4): the full Blocker body must fit outside the ring with the whole margin. */
export function morphKeepOutOk(world: World, x: number, y: number): boolean {
  return keepOutClear(
    world,
    x,
    y,
    blockerRadius(world) + world.config.roles.blocker.keepOutMargin * 0.5,
  );
}

/**
 * Projects (x, y) radially out of the keep-out ring for a body of radius r, to
 * the ring plus the full margin, into out[0..1]. Returns the projection
 * distance (0 if already clear). A centre exactly on the egg goes straight
 * down (+y, towards the armies' side; mirror-invariant).
 */
export function projectFromKeepOut(
  world: World,
  x: number,
  y: number,
  r: number,
  out: Float64Array,
): number {
  out[0] = x;
  out[1] = y;
  if (keepOutClear(world, x, y, r)) return 0;
  const { eggX, eggY } = world.arena;
  let dx = x - eggX;
  let dy = y - eggY;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d < 1e-9) {
    dx = 0;
    dy = 1;
  } else {
    dx /= d;
    dy /= d;
  }
  const k = keepOutRadius(world) + r + world.config.roles.blocker.keepOutMargin;
  out[0] = eggX + dx * k;
  out[1] = eggY + dy * k;
  return k - d;
}

/** Morph duration in ticks (at least 1). */
export function morphTicks(world: World): number {
  return Math.max(
    1,
    Math.round(world.config.roles.blocker.morphSeconds * world.config.sim.tickRate),
  );
}

/** Max-speed multiplier for unit i (1 for a Racer; blends to speedScale while morphing). */
export function speedFactor(world: World, i: number): number {
  const r = world.roles;
  const s = world.config.roles.blocker.speedScale;
  if (r.role[i] === ROLE_BLOCKER) return s;
  if (r.morphing[i] === 1) return 1 + (s - 1) * (r.morphProgress[i] / morphTicks(world));
  return 1;
}

/** Parks an autonomous specialist at its current position (station-keeping). */
export function setStation(world: World, i: number): void {
  world.roles.stationX[i] = world.posX[i];
  world.roles.stationY[i] = world.posY[i];
}

/**
 * Partial-acceptance ranking, shared by the simulation (applyMorph) and the
 * controller's prediction (FC-R): orders the first m candidates of the
 * CALLER-OWNED buffers ids/keys (keys = squared distance from the egg) in
 * place, farthest first, ties by a hash of the mirror-pair index (stable), and
 * returns how many of them take the `slots` remaining. Reads world state
 * only; allocation-free (insertion sort; m <= perTeam, run only when a
 * request exceeds the remaining slots).
 */
export function rankMorphCandidates(
  world: World,
  ids: Int32Array,
  keys: Float64Array,
  m: number,
  slots: number,
): number {
  if (m <= slots) return m;
  const pt = world.perTeam;
  for (let a = 1; a < m; a++) {
    const id = ids[a];
    const key = keys[a];
    const h = hash32(id >= pt ? id - pt : id);
    let b = a - 1;
    while (b >= 0) {
      const kb = keys[b];
      if (kb > key) break;
      if (kb === key) {
        const ib = ids[b];
        if (hash32(ib >= pt ? ib - pt : ib) <= h) break;
      }
      ids[b + 1] = ids[b];
      keys[b + 1] = kb;
      b--;
    }
    ids[b + 1] = id;
    keys[b + 1] = key;
  }
  return Math.max(0, slots);
}

/**
 * Applies a Morph request to the n validated (own team, alive, swimming),
 * ascending, unique IDs. Returns the number accepted.
 */
export function applyMorph(world: World, ids: Int32Array, n: number, team: number): number {
  const r = world.roles;
  const rej = team * REJECT_COUNT;
  const { rankIds, rankKey } = r;
  const { eggX, eggY } = world.arena;
  let m = 0;
  for (let k = 0; k < n; k++) {
    const i = ids[k];
    if (r.role[i] !== ROLE_RACER || r.morphing[i] === 1) {
      r.morphRejected[rej + REJECT_ALREADY]++;
      continue;
    }
    if (!morphKeepOutOk(world, world.posX[i], world.posY[i])) {
      r.morphRejected[rej + REJECT_KEEPOUT]++;
      continue;
    }
    rankIds[m] = i;
    const dx = world.posX[i] - eggX;
    const dy = world.posY[i] - eggY;
    rankKey[m] = dx * dx + dy * dy;
    m++;
  }
  const slots = blockerSlotsLeft(world, team);
  const take = rankMorphCandidates(world, rankIds, rankKey, m, slots);
  if (m > take) r.morphRejected[rej + REJECT_CAPACITY] += m - take;
  for (let k = 0; k < take; k++) {
    const i = rankIds[k];
    r.morphing[i] = 1;
    r.body[i] = 1;
    r.morphProgress[i] = 0;
    r.morphStall[i] = 0;
    r.roleChangeStep[i] = world.tick;
    // A body has no passage and no enclosure episode (A.1.2): a stale window
    // can never make the unit soft again if this morph later rolls back.
    r.passFrom[i] = 0;
    r.passUntil[i] = 0;
    r.passKind[i] = 0;
    r.emergCount[i] = 0;
    r.unresolvedTicks[i] = 0;
    if (r.encState[i] !== ENC_NONE) {
      r.encState[i] = ENC_NONE;
      r.encActive--;
    }
    // An autonomous unit stops racing and transforms where it is; ordered or
    // holding units keep their order while they morph.
    if (world.orders.order[i] === ORDER_NONE) setStation(world, i);
    // F1: accepted Morph for this unit (pairs with a Hold accepted this tick).
    notePairMorph(world, i);
  }
  r.morphingCount[team] += take;
  r.morphAccepted[team] += take;
  r.bodies += take;
  if (take > 0) r.version++;
  return take;
}

/** Per-tick morph progress, completion and rollback (after contact resolution). */
export function updateMorphs(world: World, onRollback: (world: World, i: number) => void): void {
  const r = world.roles;
  let left = 0;
  for (let t = 0; t < r.morphingCount.length; t++) left += r.morphingCount[t];
  if (left === 0) return;
  const total = morphTicks(world);
  const rR = world.config.racer.radius;
  const rB = blockerRadius(world);
  const stallLimit = world.config.roles.blocker.morphStallTicks;
  const slack = world.config.roles.blocker.contactSlack;
  const { eggX, eggY } = world.arena;
  const { posX, posY, alive, state } = world;
  const radius = r.radius;
  const contactR = contactRadius(world);
  const tick = world.tick;
  const grow = r.growMark;
  // Pass 1 (A.1.1, FC-G): decide every growth step from ONE pre-growth
  // snapshot, on a fresh grid (contacts moved units after their rebuild).
  // A step r -> nr is taken only if tissue and the keep-out ring are clear
  // AND no obstructed pair would overlap by more than contactSlack, with every
  // morphing neighbour taken at ITS next radius (conservative, so the
  // decisions are order-independent and valid when all are applied together).
  rebuildGrid(world);
  let pending = left;
  for (let i = 0; i < world.capacity && pending > 0; i++) {
    if (r.morphing[i] === 0) continue;
    pending--;
    grow[i] = 0;
    const nr = nextMorphRadius(r.morphProgress[i], total, rR, rB);
    const x = posX[i];
    const y = posY[i];
    if (!isClear(world.arena, x, y, nr) || !keepOutClear(world, x, y, nr)) continue;
    const n = queryRadius(world, x, y, nr + rB, r.query);
    let ok = true;
    for (let k = 0; k < n && ok; k++) {
      const j = r.query[k];
      if (j === i || alive[j] === 0 || state[j] !== STATE_SWIMMING) continue;
      if (r.body[j] === 0 && !obstructsAt(world, i, j, tick)) continue;
      const rj =
        r.morphing[j] === 1 ? nextMorphRadius(r.morphProgress[j], total, rR, rB) : radius[j];
      const lim = nr + rj - slack;
      if (lim <= 0) continue;
      const dx = posX[j] - x;
      const dy = posY[j] - y;
      if (dx * dx + dy * dy < lim * lim) ok = false;
    }
    if (ok) grow[i] = 1;
  }
  // Pass 2: apply all decisions (no rollback is resolved here, see pass 3).
  let nRb = 0;
  for (let i = 0; i < world.capacity && left > 0; i++) {
    if (r.morphing[i] === 0) continue;
    left--;
    const team = world.team[i];
    if (grow[i] === 1) {
      grow[i] = 0;
      const next = r.morphProgress[i] + 1;
      r.morphProgress[i] = next;
      r.radius[i] = nextMorphRadius(next - 1, total, rR, rB);
      r.morphStall[i] = 0;
      if (next >= total) {
        r.radius[i] = rB;
        r.morphing[i] = 0;
        r.role[i] = ROLE_BLOCKER;
        r.morphingCount[team]--;
        r.blockers[team]++;
        r.morphCompleted[team]++;
        r.roleChangeStep[i] = tick;
        r.version++;
        // F1: a successful Morph keeps its Hold; the pairing is no longer needed.
        world.orders.paired[i] = 0;
        if (world.orders.order[i] === ORDER_NONE) setStation(world, i);
      }
      continue;
    }
    r.morphStall[i]++;
    if (r.morphStall[i] < stallLimit) continue;
    // Rollback: a valid Racer again.
    r.morphing[i] = 0;
    r.body[i] = 0;
    r.radius[i] = rR;
    r.morphProgress[i] = 0;
    r.morphStall[i] = 0;
    r.morphingCount[team]--;
    r.morphFailed[team]++;
    r.bodies--;
    r.roleChangeStep[i] = tick;
    r.version++;
    const dx = posX[i] - eggX;
    const dy = posY[i] - eggY;
    if (dx * dx + dy * dy <= contactR * contactR) r.contactBlocked[i] = 1;
    r.rollbackIds[nRb++] = i;
  }
  // Pass 3 (A.1.2 R1): only now, with EVERY growth, completion and rollback
  // of this step applied, resolve the rolled-back Racers against the FINAL
  // body positions, radii and membership. Body positions have not changed
  // since the rebuild above (pass 2 changes radii and roles only; the query
  // reach is the full Blocker radius and the body flag is read live), so the
  // grid is exact. Racers never obstruct Racers, so the order is irrelevant;
  // ascending ID order is kept for reproducibility.
  for (let k = 0; k < nRb; k++) onRollback(world, r.rollbackIds[k]);
}

/** Radius after growth step progress -> progress + 1 (linear, Racer -> Blocker). */
function nextMorphRadius(progress: number, total: number, rR: number, rB: number): number {
  const next = progress + 1;
  return next >= total ? rB : rR + (rB - rR) * (next / total);
}

/**
 * Fingerprint of every future-affecting role and Hold value. Separate from
 * hashWorld (whose pins verify the all-Racer path) and hashOrders.
 */
export function hashRoles(world: World): number {
  const r = world.roles;
  const o = world.orders;
  let h = fnv1aU32(world.tick, FNV_OFFSET_BASIS);
  h = fnv1aU32(r.bodies, h);
  h = fnv1aU32(r.contactDiscarded, h);
  h = fnv1aU32(r.contactBackoffs, h);
  h = fnv1aU32(r.contactSeparations, h);
  h = fnv1aU32(r.contactUnresolved, h);
  h = fnv1aU32(r.keepOutProjections, h);
  h = fnv1aU32(r.keepOutFallbacks, h);
  h = fnv1aU32(r.passGrants, h);
  h = fnv1aU32(r.maxBlockedTicks, h);
  h = fnv1aU32(r.encActive, h);
  h = fnv1aU32(r.emergencyGrants, h);
  h = fnv1aU32(r.emergencyDenied, h);
  h = fnv1aU32(r.emergencyReanchors, h);
  h = fnv1aU32(r.encEscapes, h);
  h = fnv1aU32(r.normalSuperseded, h);
  for (const arr of [
    r.role,
    r.morphing,
    r.body,
    r.radius,
    r.morphProgress,
    r.morphStall,
    r.contactBlocked,
    r.roleChangeStep,
    r.passUntil,
    r.passFrom,
    r.epStart,
    r.epLast,
    r.epProgress,
    r.blockedSince,
    r.unresolvedTicks,
    r.encState,
    r.emergCount,
    r.passKind,
    r.stationX,
    r.stationY,
    r.blockers,
    r.morphingCount,
    r.morphAccepted,
    r.morphCompleted,
    r.morphFailed,
    r.holdAccepted,
    r.holdExpired,
    r.morphRejected,
    r.holdRejected,
    o.holding,
    o.holdUntil,
    o.holdCooldownUntil,
  ]) {
    h = fnv1a(arr, h);
  }
  return h;
}
