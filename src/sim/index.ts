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
  CMD_HOLD,
  CMD_MORPH,
  CMD_MOVE,
  CMD_RESUME,
  findCommandOutcome,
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
  applyHold,
  finishOrder,
  projectDestination,
  resumeAutonomy,
} from './orders';
export { breakPendingPair, notePairHold, notePairMorph, PAIR_HOLD, PAIR_MORPH } from './pairing';
export { slideFlip } from './tangent';
export { computeBlockerInfluence, obstructs, obstructsAt, resolveContacts } from './contacts';
export { inEmergencyWindow, physicallyClear, updateEmergency } from './emergency';
export {
  AUDIT_BB_VIOLATIONS,
  AUDIT_BODY_BODY,
  AUDIT_SETTLED,
  AUDIT_SIZE,
  AUDIT_UNRESOLVED,
  AUDIT_VIOLATIONS,
  auditContacts,
} from './geometry-audit';
export {
  blockerCap,
  blockerRadius,
  blockerSlotsLeft,
  hashRoles,
  inKeepOut,
  keepOutClear,
  keepOutRadius,
  morphKeepOutOk,
  projectFromKeepOut,
  morphTicks,
  rankMorphCandidates,
  speedFactor,
} from './roles';
export { checkVictory, contactRadius, isEligibleRacer, segmentTouchesCircle } from './victory';
export { polyCos, polySin } from './poly';
export { sampleSeparationNeighbors } from './neighbors';
export { step } from './step';
export {
  ORDER_HOLD,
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
  REJECT_ALREADY,
  REJECT_CAPACITY,
  REJECT_COOLDOWN,
  REJECT_COUNT,
  REJECT_KEEPOUT,
  NO_STEP,
  ENC_ACTIVE,
  ENC_EXHAUSTED,
  ENC_NONE,
  PASS_EMERGENCY,
  PASS_NORMAL,
  ROLE_BLOCKER,
  ROLE_RACER,
  STATE_ABSORBED,
  STATE_ORBITING,
  NO_BAND,
  STATE_SWIMMING,
  type Grid,
  type MatchState,
  type OrderState,
  type RoleState,
  type SimStats,
  type World,
} from './world';
