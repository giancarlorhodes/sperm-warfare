/**
 * Read-only audit of contact geometry (Phase 1C.1A.3 Corrective Checkpoint
 * A.1.1, U3 / FC-G). Never called by step(): tests and benches call it AFTER
 * a step, on the final STORED Float32 positions and radii (after integration,
 * contacts, orders and morph growth), passing the index of the step that
 * produced them (world.tick - 1), so pass eligibility is evaluated exactly as
 * that step did.
 *
 * Brute force over bodies (O(N * bodies)); allocation-free.
 */
import { obstructsAt } from './contacts';
import { STATE_SWIMMING, type World } from './world';

/** Indices into the audit output (Float64Array(AUDIT_SIZE)). */
export const AUDIT_SETTLED = 0; // max overlap of an obstructed pair not flagged unresolved
export const AUDIT_UNRESOLVED = 1; // max overlap of a Racer flagged unresolved in this step
export const AUDIT_VIOLATIONS = 2; // unflagged obstructed pairs overlapping by more than contactSlack
export const AUDIT_BODY_BODY = 3; // max body-body overlap
export const AUDIT_BB_VIOLATIONS = 4; // body-body pairs overlapping by more than contactSlack
export const AUDIT_SIZE = 5;

/** Float32 storage tolerance on a distance (positions < 4096; see FC1). */
const EPS = 2e-4; // > the FC1 Float32 distance bound (~1.73e-4 wu below 4096)

export function auditContacts(world: World, stepIndex: number, out: Float64Array): void {
  out.fill(0);
  const r = world.roles;
  if (r.bodies === 0) return;
  const { posX, posY, alive, state } = world;
  const radius = r.radius;
  const slack = world.config.roles.blocker.contactSlack;
  const n = world.capacity;
  for (let s = 0; s < n; s++) {
    if (r.body[s] === 0 || alive[s] === 0 || state[s] !== STATE_SWIMMING) continue;
    for (let j = 0; j < n; j++) {
      if (j === s || alive[j] === 0 || state[j] !== STATE_SWIMMING) continue;
      if (r.body[j] === 1 && j < s) continue; // body pairs once
      const dx = posX[j] - posX[s];
      const dy = posY[j] - posY[s];
      const o = radius[s] + radius[j] - Math.sqrt(dx * dx + dy * dy);
      if (o <= 0) continue;
      if (r.body[j] === 1) {
        if (o > out[AUDIT_BODY_BODY]) out[AUDIT_BODY_BODY] = o;
        if (o > slack + EPS) out[AUDIT_BB_VIOLATIONS]++;
        continue;
      }
      if (!obstructsAt(world, s, j, stepIndex)) continue;
      if (r.unresolvedTicks[j] > 0) {
        if (o > out[AUDIT_UNRESOLVED]) out[AUDIT_UNRESOLVED] = o;
      } else {
        if (o > out[AUDIT_SETTLED]) out[AUDIT_SETTLED] = o;
        if (o > slack + EPS) out[AUDIT_VIOLATIONS]++;
      }
    }
  }
}
