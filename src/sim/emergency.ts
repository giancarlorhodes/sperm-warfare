/**
 * Emergency passage for genuinely enclosed Racers (Phase 1C.1A.3 Corrective
 * Checkpoint A.1.2, human-approved Alternative A, Codex A12-01 / A12-02).
 *
 * A collision RECOVERY mechanism, distinct from tactical blocking and from
 * the 3 s anti-lockdown rule (sim/contacts.ts phase d, unchanged):
 *
 * - Enclosure episode: starts at the first step a Racer ends with an
 *   unresolved hard overlap (above contactSlack after back-off and
 *   separation; roles.unresolvedTicks 0 -> 1). It ends ONLY when the Racer is
 *   PHYSICALLY CLEAR (overlap <= contactSlack with every relevant body) on the
 *   final stored geometry of a step - never because the unresolved counter
 *   reset, a soft window began or one hard step happened to resolve.
 * - Grant: when the 5th consecutive unresolved hard step has just ended (k >=
 *   emergencyUnresolvedTicks) and the Racer is still not clear, it squeezes
 *   through for the normal pass window, exactly steps t+1 ... t+passTicks
 *   (step t itself stays hard and auditable). At most emergencyMaxPerEpisode
 *   grants per episode; a further request is denied (ENC_EXHAUSTED) and the
 *   Racer stays hard, so a persistent enclosure remains visible.
 * - Held Racers (HD-R3): the Hold order, timer and cooldown are untouched.
 *   During its own emergency window the anchor pull is suspended
 *   (sim/steering.ts); on the clearance that ends an episode with at least one
 *   grant, the anchor moves ONCE to where the Racer escaped.
 * - Normal anti-lockdown windows decided in phase (d) are written here, with
 *   unchanged timing, unless an emergency grant replaces them in this step.
 *
 * Runs after updateOrders and updateMorphs (final positions, radii, body
 * membership and orders of the step). Skipped unless an episode is open or a
 * normal window is due, so the all-Racer simulation is unchanged.
 * Allocation-free; one bounded grid query per open episode.
 */
import { queryRadius } from './grid';
import { blockerRadius } from './roles';
import {
  ENC_ACTIVE,
  ENC_EXHAUSTED,
  ENC_NONE,
  ORDER_HOLD,
  PASS_EMERGENCY,
  PASS_NORMAL,
  STATE_SWIMMING,
  type World,
} from './world';

/**
 * True if Racer u is physically clear of every relevant body (one that would
 * obstruct it without a pass: any team-rule body, all bodies while
 * obstructsFriendly) on the CURRENT stored geometry. No body moves after the
 * contact pass's last grid rebuild (and updateMorphs rebuilds again when it
 * runs); rolled-back units are excluded by the live body flag and radii are
 * read live, so the grid query is exact for bodies.
 */
export function physicallyClear(world: World, u: number): boolean {
  const r = world.roles;
  if (r.bodies === 0) return true;
  const { posX, posY, alive, state } = world;
  const slack = world.config.roles.blocker.contactSlack;
  const friendly = world.config.roles.blocker.obstructsFriendly;
  const ru = r.radius[u];
  const x = posX[u];
  const y = posY[u];
  const n = queryRadius(world, x, y, ru + blockerRadius(world), r.query);
  for (let k = 0; k < n; k++) {
    const s = r.query[k];
    if (s === u || r.body[s] === 0 || alive[s] === 0 || state[s] !== STATE_SWIMMING) continue;
    if (!friendly && world.team[s] === world.team[u]) continue;
    const dx = x - posX[s];
    const dy = y - posY[s];
    const lim = r.radius[s] + ru - slack;
    if (lim > 0 && dx * dx + dy * dy < lim * lim) return false;
  }
  return true;
}

function closeEpisode(world: World, u: number): void {
  const r = world.roles;
  r.encState[u] = ENC_NONE;
  r.emergCount[u] = 0;
  r.encActive--;
}

export function updateEmergency(world: World): void {
  const r = world.roles;
  if (r.encActive === 0 && r.normalDueCount === 0) return;
  const al = world.config.roles.antiLockdown;
  const passTicks = Math.max(1, Math.round(al.passSeconds * world.config.sim.tickRate));
  const trigger = al.emergencyUnresolvedTicks;
  const budget = al.emergencyMaxPerEpisode;
  const tick = world.tick;
  const { alive, state } = world;
  const orders = world.orders;
  for (let u = 0; u < world.capacity; u++) {
    const due = r.normalDue[u];
    if (r.encState[u] === ENC_NONE && due === 0) continue;
    r.normalDue[u] = 0;
    let emergency = false;
    if (r.encState[u] !== ENC_NONE) {
      if (r.body[u] === 1 || alive[u] === 0 || state[u] !== STATE_SWIMMING) {
        // No longer a swimming Racer (scored, absorbed): nothing to escape from.
        closeEpisode(world, u);
      } else if (physicallyClear(world, u)) {
        // Verified escape on the final geometry of this step.
        const granted = r.emergCount[u] > 0;
        closeEpisode(world, u);
        r.encEscapes++;
        if (granted && orders.order[u] === ORDER_HOLD) {
          // HD-R3: hold where it escaped, once (the episode is now closed).
          orders.slotX[u] = world.posX[u];
          orders.slotY[u] = world.posY[u];
          r.emergencyReanchors++;
        }
      } else if (
        r.unresolvedTicks[u] >= trigger &&
        !(r.passUntil[u] > tick && r.passFrom[u] <= tick)
      ) {
        if (r.emergCount[u] < budget) {
          r.passFrom[u] = tick + 1;
          r.passUntil[u] = tick + 1 + passTicks;
          r.passKind[u] = PASS_EMERGENCY;
          r.emergCount[u]++;
          r.encState[u] = ENC_ACTIVE;
          r.emergencyGrants++;
          emergency = true;
        } else if (r.encState[u] === ENC_ACTIVE) {
          r.encState[u] = ENC_EXHAUSTED;
          r.emergencyDenied++;
        }
      }
    }
    if (due === 1) {
      if (emergency) {
        r.normalSuperseded++;
      } else {
        // Normal anti-lockdown window (unchanged timing, decided in phase d):
        // soft for steps tick+1 ... tick+passTicks; a pass still active in
        // this step keeps its start.
        if (!(r.passUntil[u] > tick && r.passFrom[u] <= tick)) r.passFrom[u] = tick + 1;
        r.passUntil[u] = tick + 1 + passTicks;
        r.passKind[u] = PASS_NORMAL;
        r.passGrants++;
      }
    }
  }
  r.normalDueCount = 0;
}

/** Opens an enclosure episode for Racer u if none is open (first unresolved hard step). */
export function openEpisode(world: World, u: number): void {
  const r = world.roles;
  if (r.encState[u] !== ENC_NONE) return;
  r.encState[u] = ENC_ACTIVE;
  r.emergCount[u] = 0;
  r.encActive++;
}

/** True while Racer u is inside its own emergency window during step `stepIndex`. */
export function inEmergencyWindow(world: World, u: number, stepIndex: number): boolean {
  const r = world.roles;
  return (
    r.passKind[u] === PASS_EMERGENCY &&
    r.encState[u] !== ENC_NONE &&
    r.passUntil[u] > stepIndex &&
    r.passFrom[u] <= stepIndex
  );
}
