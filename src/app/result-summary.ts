/**
 * End-of-match summary (pure; reads the FROZEN world after a result).
 *
 * States facts only:
 * - who touched the egg membrane first, when (simulated time and tick) and why
 *   the match ended (contact, same-tick contact, no swimmers, time limit);
 * - the deciding swimmer's identity and its recorded order history (following
 *   a Move order, recovering after one, swimming on its own after one, or never
 *   ordered) plus its lane when it was swimming on its own. A recorded order
 *   does not prove the order caused the result, so the text never says so;
 * - the nearest opposing swimmer's straight-line distance to the membrane in
 *   the frozen state. No time margin is shown: the match stops at the first
 *   contact, so the other army's time is never measured (and the game never
 *   steps past a result to find it).
 */
import { formatDistance } from './distance-format';
import { LANE_FLANK } from '../config/arena';
import {
  ORDER_MOVE,
  ORDER_RECOVER,
  REASON_NO_RACERS,
  REASON_TIME_LIMIT,
  RESULT_BLUE,
  RESULT_DRAW,
  RESULT_NONE,
  swimmingCount,
  TEAM_BLUE,
  TEAM_RED,
  type World,
} from '../sim';
import { membraneDistance, nearestToMembrane } from './race-feedback';

export interface ResultView {
  readonly outcome: 'victory' | 'defeat' | 'draw';
  readonly title: string;
  readonly lines: readonly string[];
}

export const TEAM_NAMES = ['Cyan', 'Amber'] as const;

/** m:ss.s of simulated time for a tick. */
export function clockText(tick: number, tickRate: number): string {
  const s = tick / tickRate;
  const m = Math.floor(s / 60);
  const rest = s - m * 60;
  return `${m}:${rest < 10 ? '0' : ''}${rest.toFixed(1)}`;
}

function laneText(world: World, i: number): string {
  return world.lane[i] === LANE_FLANK ? 'outer flank' : 'central channel';
}

/** The deciding swimmer and its recorded order history (facts, not causes). */
export function describeSwimmer(world: World, i: number, playerTeam: number): string {
  const team = world.team[i];
  const name = `${TEAM_NAMES[team]} swimmer #${i}`;
  const o = world.orders;
  const since = o.orderedSince[i];
  const rate = world.config.sim.tickRate;
  const issued = since >= 0 ? ` (issued at ${clockText(since, rate)})` : '';
  const yours = team === playerTeam ? 'your' : 'a';
  if (o.order[i] === ORDER_MOVE) return `${name} was following ${yours} Move order${issued}.`;
  if (o.order[i] === ORDER_RECOVER) {
    return `${name} was swimming clear of tissue after ${yours} Move order${issued}.`;
  }
  if (since >= 0) {
    return `${name} received ${yours} Move order at ${clockText(since, rate)}, then swam on its own via the ${laneText(world, i)}.`;
  }
  const never = team === playerTeam ? ', with no order' : '';
  return `${name} swam on its own via the ${laneText(world, i)}${never}.`;
}

/** Nearest swimmer of `team` to the membrane in the frozen state, as text. */
function nearestText(world: World, team: number): string {
  const i = nearestToMembrane(world, team);
  if (i < 0) {
    // All-Racer matches: unchanged text. With specialists, swimmers can remain
    // although none of them could win.
    return world.roles.bodies > 0 && swimmingCount(world, team) > 0
      ? `No eligible ${TEAM_NAMES[team]} Racers were left.`
      : `No ${TEAM_NAMES[team]} swimmers were left.`;
  }
  const d = formatDistance(membraneDistance(world, i));
  return `Nearest ${TEAM_NAMES[team]} swimmer at the finish: ${d} from the membrane (straight line).`;
}

export function summarizeResult(
  world: World,
  playerTeam: number,
  ordersGiven: number,
  logComplete: boolean,
  /**
   * Optional counter for the "Swimming" line (development prototypes pass a
   * Racer count). Default: swimmingCount, so normal matches are unchanged.
   */
  swimming: (world: World, team: number) => number = swimmingCount,
): ResultView | null {
  const m = world.match;
  if (m.result === RESULT_NONE) return null;
  const rate = world.config.sim.tickRate;
  const lines: string[] = [];
  let outcome: ResultView['outcome'] = 'draw';
  let title = 'DRAW';
  if (m.result === RESULT_DRAW) {
    if (m.reason === REASON_NO_RACERS) {
      // All-Racer matches: unchanged text. With specialists, swimmers can be
      // left that are not eligible Racers (Blockers cannot win).
      lines.push(
        world.roles.bodies > 0 &&
          swimmingCount(world, TEAM_BLUE) + swimmingCount(world, TEAM_RED) > 0
          ? 'Neither army had an eligible Racer left to reach the egg.'
          : 'Neither army had a swimmer left to reach the egg.',
      );
    } else if (m.reason === REASON_TIME_LIMIT) {
      lines.push(
        `Time limit (${clockText(world.config.rules.timeLimitSeconds * rate, rate)} simulated) reached with no contact.`,
      );
    } else {
      lines.push('Both armies touched the egg membrane on the same simulation tick.');
      for (const t of [TEAM_BLUE, TEAM_RED]) {
        const i = m.contactUnit[t];
        if (i >= 0) lines.push(describeSwimmer(world, i, playerTeam));
      }
    }
  } else {
    const winner = m.result === RESULT_BLUE ? TEAM_BLUE : TEAM_RED;
    const loser = winner === TEAM_BLUE ? TEAM_RED : TEAM_BLUE;
    outcome = winner === playerTeam ? 'victory' : 'defeat';
    title = outcome === 'victory' ? 'VICTORY' : 'DEFEAT';
    lines.push(`${TEAM_NAMES[winner]} touched the egg membrane first.`);
    const i = m.contactUnit[winner];
    if (i >= 0) lines.push(describeSwimmer(world, i, playerTeam));
    lines.push(nearestText(world, loser));
  }
  lines.push(`Finish: ${clockText(m.resultTick, rate)} simulated (tick ${m.resultTick}).`);
  lines.push(
    `Swimming: Cyan ${swimming(world, TEAM_BLUE)} · Amber ${swimming(world, TEAM_RED)} · Orders given ${ordersGiven}${logComplete ? '' : '+'}`,
  );
  return { outcome, title, lines };
}
