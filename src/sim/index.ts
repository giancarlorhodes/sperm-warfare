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
export {
  applyCommands,
  CMD_MOVE,
  CMD_RESUME,
  NO_COMMANDS,
  normalizeIds,
  type Command,
  type CommandKind,
} from './commands';
export { createMatch, hashArrival, hashOrders, hashResult, hashWorld, resetMatch } from './match';
export {
  destinationClearance,
  PROJECT_ADJUSTED,
  PROJECT_INVALID,
  PROJECT_OK,
  projectDestination,
  resumeAutonomy,
} from './orders';
export { checkVictory, contactRadius, segmentTouchesCircle } from './victory';
export { polyCos, polySin } from './poly';
export { sampleSeparationNeighbors } from './neighbors';
export { step } from './step';
export {
  ORDER_MOVE,
  ORDER_NONE,
  ORDER_RECOVER,
  OUTCOME_CANCELLED,
  OUTCOME_COMPLETED,
  OUTCOME_COUNT,
  OUTCOME_INVALID,
  OUTCOME_STUCK,
  OUTCOME_SUPERSEDED,
  OUTCOME_TIMEOUT,
  REASON_CONTACT,
  REASON_NO_RACERS,
  REASON_NONE,
  REASON_TIME_LIMIT,
  RESULT_BLUE,
  RESULT_DRAW,
  RESULT_NONE,
  RESULT_RED,
  STATE_ABSORBED,
  STATE_ORBITING,
  NO_BAND,
  STATE_SWIMMING,
  type Grid,
  type MatchState,
  type OrderState,
  type SimStats,
  type World,
} from './world';
