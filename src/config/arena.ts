/**
 * Arena geometry in world units (origin top-left, +y down).
 *
 * MIRROR BY CONSTRUCTION: only the Blue (left) half is configured here.
 * The simulation derives the Red half by mirroring x -> width - x, so the
 * two teams are geometrically identical and neither has a starting advantage.
 *
 * Topology (approved): two organic lobes separated by a narrow central
 * channel that both armies share and contest; each army also has its own
 * long, wide flank around the outside of its lobe. Both routes end at the egg.
 */

export interface CircleDef {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

export interface WaypointDef {
  readonly x: number;
  readonly y: number;
  /** Lateral spread: units aim within +/- halfWidth of the lane centre line. */
  readonly halfWidth: number;
}

export interface RectDef {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export const LANE_CHANNEL = 0;
export const LANE_FLANK = 1;
export const LANE_COUNT = 2;

export const ARENA = {
  width: 4000,
  height: 2400,

  egg: {
    x: 2000,
    y: 420,
    /** Visible cell body. */
    radius: 120,
    /** Outer membrane (zona pellucida); arrival is measured from here. */
    membraneRadius: 165,
    /**
     * Interim (Phase 1B.2) arrival: a racer within membraneRadius + arrivalMargin
     * is absorbed (removed from movement). Phase 1B.4 adds orbit bands.
     */
    arrivalMargin: 20,
  },

  /**
   * Left lobe as a union of overlapping circles. The renderer draws these
   * same circles, so the visible obstacle matches collision exactly.
   * Inner edges stop at x = 1930, leaving a 140-unit central channel.
   */
  leftLobe: [
    { x: 1720, y: 900, r: 210 },
    { x: 1700, y: 1300, r: 230 },
    { x: 1730, y: 1720, r: 200 },
    { x: 1330, y: 830, r: 200 },
    { x: 1300, y: 1180, r: 330 },
    { x: 1250, y: 1640, r: 290 },
    { x: 880, y: 1380, r: 270 },
    { x: 930, y: 1000, r: 190 },
    // Fillers: close enclosed pockets between circles (unreachable gaps a unit could be pushed into).
    { x: 1545, y: 1530, r: 125 },
    { x: 1505, y: 915, r: 40 },
  ] satisfies readonly CircleDef[],

  /** Blue lanes, in order. The final target is always the egg (appended by the sim). */
  blueLanes: [
    // LANE_CHANNEL: across the bottom to the channel mouth, straight up the channel.
    [
      { x: 2000, y: 1990, halfWidth: 40 },
      { x: 2000, y: 1300, halfWidth: 40 },
      { x: 2000, y: 690, halfWidth: 40 },
    ],
    // LANE_FLANK: up the outer edge, over the top of the lobe, then to the egg.
    [
      { x: 430, y: 1960, halfWidth: 130 },
      { x: 330, y: 1300, halfWidth: 160 },
      { x: 420, y: 640, halfWidth: 160 },
      { x: 1000, y: 340, halfWidth: 140 },
      { x: 1580, y: 330, halfWidth: 110 },
    ],
  ] satisfies readonly (readonly WaypointDef[])[],

  /** Blue spawn region (lower left, below the lobe). */
  blueSpawn: { x0: 720, y0: 2020, x1: 1700, y1: 2340 } satisfies RectDef,

  /**
   * Seeded jitter (world units) added to spawn x before splitting lanes 50/50.
   * 0 = leftmost half always takes the flank; larger = more mixing.
   */
  laneMixing: 260,
} as const;
