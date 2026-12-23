/** Public simulation API. Rendering, UI, tests and benchmarks import from here. */
export {
  buildArena,
  isClear,
  obstacleClearance,
  routeLength,
  segmentClearance,
  TEAM_BLUE,
  TEAM_COUNT,
  TEAM_RED,
  type Arena,
  type Waypoint,
} from './arena';
export { arrivedCount, processArrivals, swimmingCount, updateOrbits } from './arrival';
export { queryRadius, rebuildGrid } from './grid';
export { hash32 } from './hash';
export { resolveCollisions } from './integrate';
export { createMatch, hashArrival, hashWorld, resetMatch } from './match';
export { polyCos, polySin } from './poly';
export { sampleSeparationNeighbors } from './neighbors';
export { step } from './step';
export {
  STATE_ABSORBED,
  STATE_ORBITING,
  NO_BAND,
  STATE_SWIMMING,
  type Grid,
  type SimStats,
  type World,
} from './world';
