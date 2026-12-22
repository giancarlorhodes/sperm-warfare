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
export { arrivedCount } from './arrival';
export { queryRadius, rebuildGrid } from './grid';
export { hash32 } from './hash';
export { resolveCollisions } from './integrate';
export { createMatch, hashWorld, polyCos, polySin, resetMatch } from './match';
export { sampleSeparationNeighbors } from './neighbors';
export { step } from './step';
export {
  STATE_ABSORBED,
  STATE_ARRIVED,
  STATE_SWIMMING,
  type Grid,
  type SimStats,
  type World,
} from './world';
