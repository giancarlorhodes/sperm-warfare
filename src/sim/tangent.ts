/**
 * Slide-tangent side choice (A.1.3 Stage 5, tie2).
 *
 * Blocker avoidance (contacts.ts) and obstacle avoidance (steering.ts) add a
 * tangent t = (-ny, nx) to the normal, flipped when it disagrees with the
 * unit's heading or seek direction (dot < 0). When the direction points almost
 * exactly along the normal, |dot| is inside the bounded near-tie interval
 * |dot| < TANGENT_TIE_EPSILON and the sign is decided by rounding, which can
 * favour one team. Inside that interval each team takes a fixed rotation
 * sense, mirrored between the teams (Cyan +1: keep t; Amber -1: flip), as
 * integrate.ts already does for exact ties. Outside it the decision is
 * unchanged. No randomness, ID or iteration-order dependence, no extra force.
 */
import { TANGENT_TIE_EPSILON } from '../config/sim';
import { TEAM_RED } from './arena';

/** True if the tangent (-ny, nx) must be flipped for a unit of `team`, given dot = t . direction. */
export function slideFlip(dot: number, team: number): boolean {
  if (dot < TANGENT_TIE_EPSILON && dot > -TANGENT_TIE_EPSILON) return team === TEAM_RED;
  return dot < 0;
}
