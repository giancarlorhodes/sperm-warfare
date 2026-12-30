/**
 * Specialist roles and the Hold order (Phase 1C.1A.3). INITIAL TUNING VALUES,
 * not proven balance: Checkpoint A measures them (tests/gameplay/blockers.test.ts).
 *
 * Roles are fictional gameplay mechanics inspired by the sperm-warfare
 * hypothesis, not established reproductive biology.
 *
 * RACER (role 0): the only role that can win by touching the egg membrane.
 * BLOCKER (role 1): larger, slower and heavier; obstructs Racers through
 * physical contact (sim/contacts.ts). Cannot win, damage or convert back.
 *
 * Masses are dimensionless displacement-resistance weights: in a contact
 * the overlap correction is shared in inverse proportion to mass. All finite.
 */
export const ROLES = {
  /** Displacement resistance of a Racer in a Blocker contact. */
  racerMass: 1,
  /** Racer while holding (only slightly harder to move). */
  racerHoldMass: 1.5,
  /**
   * Correctness parameter (A.1, not balance): how many recent Morph/Hold
   * command outcomes the simulation keeps for player feedback. Derived,
   * never read by the simulation and not hashed.
   */
  commandLogSize: 32,

  blocker: {
    /** Body radius as a multiple of the Racer radius (after morphing). */
    radiusScale: 2,
    /** Max speed as a fraction of the unit's own Racer max speed. */
    speedScale: 0.6,
    mass: 3,
    /** Mass while holding: much harder to displace, but finite. */
    holdMass: 8,
    /** Morph duration (simulated seconds). */
    morphSeconds: 1,
    /** Consecutive ticks without room to grow before a morph fails and rolls back. */
    morphStallTicks: 15,
    /** Specialist cap as a fraction of the starting army (floored). */
    capFraction: 0.3,
    /** Racers each team always keeps (the cap never converts below this). */
    minRacers: 1,
    /** Racers steer around a Blocker within this gap of its body (world units at scale 1). */
    avoidRange: 30,
    avoidStrength: 1.6,
    /** Slide-around weight relative to the radial avoidance push. */
    avoidTangent: 1.2,
    /**
     * Keep-out ring around the egg: Blockers cannot morph, hold or station
     * within membraneRadius + eggKeepOut, and are steered out of it, so they
     * can never ring the membrane and deny victory.
     */
    eggKeepOut: 150,
    /** Steering weight pushing a Blocker out of the egg keep-out ring. */
    keepOutStrength: 3,
    /**
     * Correctness parameter (A.1, not balance). The keep-out ring is a hard
     * invariant on STORED (Float32) positions: dist >= membrane + eggKeepOut +
     * radius. Positions are Float32 and every coordinate is below 4096, so one
     * stored value is off by at most half a Float32 step, 2^11 * 2^-24 ≈ 1.22e-4
     * wu per axis, i.e. a distance error of at most ~1.73e-4 wu. Bodies are
     * therefore projected out to the ring plus this margin (> 5x that error),
     * and re-projected when they come within half of it, so the strict
     * invariant always holds after storing.
     */
    keepOutMargin: 1e-3,
    /**
     * Whether Blockers physically obstruct their own team's Racers (true) or
     * only opposing Racers (false; friendly Racers then only feel ordinary
     * soft separation). Decided from the Checkpoint A gate (decision D1).
     */
    obstructsFriendly: true,
    /** Autonomous Blockers station-keep around where they stopped (soft, mass `mass`). */
    stationDeadband: 6,
    /**
     * Largest overlap (world units) a Racer may keep with an obstructing body
     * after contact resolution (provisional acceptance criterion U3). Beyond
     * it the Racer backs off along its move (sim/contacts.ts): two radial
     * corrections cancel when a Racer squeezes along the line between two
     * Blockers, so without this a gap narrower than a Racer would not stop it.
     */
    contactSlack: 1,
  },

  hold: {
    /** Hold duration (simulated seconds). */
    seconds: 5,
    /** After a Hold ends, the unit cannot Hold again for this long. */
    cooldownSeconds: 5,
    /** Correction speed towards the anchor per world unit of displacement (1/s). */
    gain: 3,
    /** Upper bound on the correction speed (world units per second). */
    maxCorrectionSpeed: 60,
    /** Within this distance of the anchor the unit stops (no orbiting). */
    deadband: 3,
  },

  /**
   * Anti-lockdown (blocked episodes, sim/contacts.ts): a non-holding Racer that
   * is hard-contacted by, or strongly deflected by, obstructing Blockers starts
   * an episode; gaps of up to pinGraceTicks keep it open (intermittent
   * contact). If over pinSeconds it makes less than pinMinProgress per second
   * of net progress towards its OWN seek target (Move slot or lane waypoint),
   * it squeezes through Blockers for passSeconds.
   */
  antiLockdown: {
    pinSeconds: 3,
    passSeconds: 1,
    /** World units per second of progress below which a blocked Racer counts as pinned. */
    pinMinProgress: 20,
    /** Correctness parameter (U5): contact gaps (ticks) that do not end an episode. */
    pinGraceTicks: 6,
    /**
     * Correctness parameter (U5): magnitude of the Blocker avoidance steering
     * vector above which a Racer counts as deflected (it is being turned away
     * before touching). The vector is avoidStrength * g^2 (plus slide-around),
     * g = 1 at contact falling to 0 at avoidRange; 0.4 ≈ within half of avoidRange.
     */
    avoidEpisodeThreshold: 0.4,
    /**
     * Correctness parameter (A.1.2, human-approved; not balance): after this
     * many CONSECUTIVE unresolved hard-contact steps (a genuine overlap above
     * contactSlack that back-off and separation could not resolve) the Racer
     * gets an emergency passage of passSeconds from the following step. Only
     * unresolved geometry triggers it; tactical delay, Hold, avoidance and
     * congestion never do (sim/emergency.ts).
     */
    emergencyUnresolvedTicks: 5,
    /**
     * Correctness parameter (A.1.2, human-approved): emergency passages per
     * enclosure episode. The budget resets only after verified physical
     * clearance, so soft/hard cycling cannot renew immunity.
     */
    emergencyMaxPerEpisode: 2,
  },
} as const;

export type RolesConfig = {
  readonly racerMass: number;
  readonly racerHoldMass: number;
  readonly commandLogSize: number;
  readonly blocker: {
    readonly [K in keyof typeof ROLES.blocker]: (typeof ROLES.blocker)[K] extends boolean
      ? boolean
      : number;
  };
  readonly hold: { readonly [K in keyof typeof ROLES.hold]: number };
  readonly antiLockdown: { readonly [K in keyof typeof ROLES.antiLockdown]: number };
};
