/**
 * Player-facing wording for the B.1 prototype (pure; unit-tested). Durations
 * come from simulation ticks. Nothing promises an advantage.
 */
import {
  DEPLOY_REJECT_NOT_READY,
  DEPLOY_REJECT_STALE,
  DEPLOY_REJECT_TARGET,
  DEPLOY_REJECT_TEAM,
  DEPLOYED,
  TARGET_EGG,
  TARGET_NOT_FINITE,
  TARGET_OK,
  TARGET_OUTSIDE,
  TARGET_TISSUE,
} from '../../../sim/ext/freeze-field';
import type { MorphRecord } from '../order-tracker';

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export function seconds(ticks: number, tickRate: number): string {
  return `${(Math.max(0, ticks) / tickRate).toFixed(1)} s`;
}

export const B1_TEXT = {
  exhausted: 'No Ready Blockers remaining. Press Esc to return to Racer controls.',
  backToRacers: 'Back to Racer controls.',
  holdUnavailable:
    'Hold is not used in B.1: turn Racers into Blockers (B), press Q, then right-click to teleport one.',
  matchOver: 'Match over — orders are closed. Press R to play again.',
  noSelection: 'Select swimmers first (click or drag).',
  noRacers: 'Only Racers can become Blockers.',
} as const;

/** Why a target is not allowed (shown next to the red ✕; nothing is spent). */
export function targetReasonText(reason: number, exclusion: number): string {
  switch (reason) {
    case TARGET_OK:
      return '';
    case TARGET_EGG:
      return `Too close to the egg (a field centre must be ${Math.round(exclusion)} away). Nothing spent.`;
    case TARGET_TISSUE:
      return 'Not open water (the Blocker must sit in a channel). Nothing spent.';
    case TARGET_OUTSIDE:
      return 'Outside the arena. Nothing spent.';
    case TARGET_NOT_FINITE:
    default:
      return 'Not a valid point. Nothing spent.';
  }
}

export function noReadyText(transforming: number, conversionsLeft: number): string {
  if (transforming > 0) {
    return `No Ready Blockers yet: ${transforming} still transforming (about 1 s when not crowded). Wait for the hexagon, then press Q.`;
  }
  if (conversionsLeft > 0) return 'No Ready Blockers: select Racers and press B first.';
  return 'No Ready Blockers left: every Blocker this match is used or active.';
}

export function aimingText(n: number, nextId: number): string {
  return `Aiming: ${plural(n, 'Ready Blocker', 'Ready Blockers')} in the group (next #${nextId}). Right-click ahead of Amber — one Blocker per click. Esc returns to Racers.`;
}

export function deployQueuedText(
  paused: boolean,
  left: number,
  freezeS: number,
  lifeS: number,
): string {
  const head = paused
    ? 'Deploy queued — it happens when you press Space.'
    : `Blocker teleported: its field freezes Amber swimmers that enter for ${freezeS} s, for ${lifeS} s.`;
  return left > 0 ? `${head} ${left} more in the group.` : `${head} ${B1_TEXT.exhausted}`;
}

export function deployOutcomeText(seq: number, outcome: number, lifeS: number): string {
  const id = `Deploy #${seq}`;
  switch (outcome) {
    case DEPLOYED:
      return `${id} confirmed — field active ${lifeS} s.`;
    case DEPLOY_REJECT_TARGET:
      return `${id} not applied: the target is not allowed.`;
    case DEPLOY_REJECT_NOT_READY:
      return `${id} not applied: that Blocker was no longer Ready.`;
    case DEPLOY_REJECT_TEAM:
      return `${id} not applied: not your Blocker.`;
    case DEPLOY_REJECT_STALE:
      return `${id} not applied (stale).`;
    default:
      return `${id}: queued.`;
  }
}

export function morphIssuedText(racers: number, room: number, paused: boolean): string {
  const who = plural(racers, 'Racer', 'Racers');
  const roomText =
    room > 0
      ? `room for up to ${plural(room, 'more Blocker', 'more Blockers')} this match`
      : 'no Blocker room left this match';
  return paused
    ? `Morph queued for ${who} (${roomText}) — it happens when you press Space.`
    : `Morph sent for ${who} (${roomText}).`;
}

/** One line for a Morph record (the simulation's confirmed counts and per-unit progress). */
export function morphRecordText(rec: MorphRecord, paused: boolean, capPercent: number): string {
  const id = `Morph #${rec.command.seq}`;
  if (rec.phase === 'queued') return paused ? `${id}: queued — press Space.` : `${id}: sent…`;
  if (rec.phase === 'notApplied') return `${id}: not applied (the match was already decided).`;
  const c = rec.confirmed!;
  let text =
    c.accepted === 0
      ? `${id}: none started`
      : `${id}: ${c.accepted} of ${c.requested} started transforming`;
  const not: string[] = [];
  if (c.capacity)
    not.push(`${c.capacity} rejected: Blocker limit (${capPercent}% of your army per match)`);
  if (c.keepOut) not.push(`${c.keepOut} rejected: too close to the egg`);
  if (c.already) not.push(`${c.already} rejected: already a Blocker or transforming`);
  if (not.length) text += `; ${not.join('; ')}`;
  text += '.';
  if (c.accepted > 0 && rec.attributed) {
    const prog: string[] = [];
    if (rec.pending) prog.push(`${rec.pending} transforming…`);
    if (rec.completed) prog.push(`${rec.completed} Ready`);
    if (rec.rolledBack) {
      prog.push(
        `${rec.rolledBack} failed: no room to grow, turned back into ${rec.rolledBack === 1 ? 'a Racer' : 'Racers'} (capacity returned)`,
      );
    }
    if (prog.length) text += ` ${prog.join(', ')}.`;
  } else if (c.accepted > 0) text += ' Per-unit progress unavailable.';
  return text;
}

export function resumeText(n: number, paused: boolean): string {
  return paused
    ? `Resume queued for ${plural(n, 'swimmer', 'swimmers')}: they race on their own again.`
    : `${plural(n, 'swimmer', 'swimmers')} racing on their own again.`;
}
