/**
 * Arena geometry in world units. Phase 1B adds obstacle, egg, lanes and spawns.
 * Layout (approved): landscape, Blue spawns lower-left, Red lower-right,
 * egg near upper-centre, mirrored left/right so neither team is favoured.
 */
export const ARENA = {
  width: 4000,
  height: 2400,
} as const;
