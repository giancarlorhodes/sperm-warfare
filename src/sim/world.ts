/**
 * World state: parallel typed arrays, one element per unit, preallocated at
 * match creation and reused across restarts. A unit's ID is its index.
 *
 * Layout: Blue units occupy [0, perTeam), Red units [perTeam, 2*perTeam).
 * Blue unit i and Red unit perTeam+i are MIRROR PARTNERS (same traits,
 * mirrored position and heading).
 *
 * Phase 1B.1 allocates spawn and kinematic state. Steering scratch and
 * movement traits arrive in 1B.2; health/orders in later milestones.
 */
import type { MatchConfig } from '../config';
import type { Arena } from './arena';

export const STATE_SWIMMING = 0;
export const STATE_ARRIVED = 1;

export interface World {
  readonly config: MatchConfig;
  readonly arena: Arena;
  readonly capacity: number;
  readonly perTeam: number;
  seed: number;
  tick: number;

  // Kinematics (current and previous tick, for render interpolation).
  readonly posX: Float32Array;
  readonly posY: Float32Array;
  readonly prevX: Float32Array;
  readonly prevY: Float32Array;
  /** Heading as a unit vector. Velocity = heading * speed (no sideways sliding). */
  readonly headX: Float32Array;
  readonly headY: Float32Array;
  readonly prevHeadX: Float32Array;
  readonly prevHeadY: Float32Array;
  readonly speed: Float32Array;

  // Per-unit traits (constant for a match, shared by mirror partners).
  /** Lateral slot within the lane, in [-1, 1] (negated for Red so partners mirror). */
  readonly laneOffset: Float32Array;
  /** Seed for stateless per-unit noise (wander, animation desync). */
  readonly noiseKey: Uint32Array;

  // Discrete state.
  readonly team: Uint8Array;
  readonly lane: Uint8Array;
  readonly waypoint: Uint8Array;
  readonly state: Uint8Array;
  readonly alive: Uint8Array;
}

export function allocateWorld(config: MatchConfig, arena: Arena): World {
  const perTeam = config.perTeam;
  const capacity = perTeam * 2;
  const f32 = () => new Float32Array(capacity);
  const u8 = () => new Uint8Array(capacity);
  return {
    config,
    arena,
    capacity,
    perTeam,
    seed: 0,
    tick: 0,
    posX: f32(),
    posY: f32(),
    prevX: f32(),
    prevY: f32(),
    headX: f32(),
    headY: f32(),
    prevHeadX: f32(),
    prevHeadY: f32(),
    speed: f32(),
    laneOffset: f32(),
    noiseKey: new Uint32Array(capacity),
    team: u8(),
    lane: u8(),
    waypoint: u8(),
    state: u8(),
    alive: u8(),
  };
}
