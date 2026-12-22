/** Public simulation API. Rendering, UI and tests import from here. */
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
export { hash32 } from './hash';
export { createMatch, hashWorld, resetMatch } from './match';
export { STATE_ARRIVED, STATE_SWIMMING, type World } from './world';
