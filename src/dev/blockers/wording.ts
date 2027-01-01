/**
 * Player-facing wording for the Blockers prototype (pure; unit-tested).
 * Durations come from simulation ticks, never wall-clock time. Nothing here
 * promises success: queued predictions say "up to", results quote the
 * simulation's confirmed counts.
 */
import type { HoldFilter } from './player-hold';
import type { HoldRecord, MorphRecord } from './order-tracker';

export const TEXT = {
  noSelection: 'Select swimmers first (click or drag).',
  noRacers: 'Only Racers can become Blockers.',
  matchOver: 'Match over — orders are closed. Press R to play again.',
  frozen: 'Match over — orders frozen.',
} as const;

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** Seconds with one decimal from a tick count. */
export function secondsText(ticks: number, tickRate: number): string {
  return `${(Math.max(0, ticks) / tickRate).toFixed(1)} s`;
}

/** "8 Racers, 2 transforming, …" for the units the player Hold filter skipped (empty if none). */
export function skippedText(f: HoldFilter, tickRate: number): string {
  const parts: string[] = [];
  if (f.racers) parts.push(plural(f.racers, 'Racer', 'Racers'));
  if (f.morphQueued) parts.push(`${f.morphQueued} with a Morph queued`);
  if (f.transforming) parts.push(`${f.transforming} still transforming`);
  if (f.holdQueued) parts.push(`${f.holdQueued} with a Hold already queued`);
  if (f.holding) {
    parts.push(`${f.holding} already holding (${secondsText(f.holdLeftTicks, tickRate)} left)`);
  }
  if (f.cooldown) {
    parts.push(
      f.cooldownLeftTicks > 0
        ? `${f.cooldown} recharging (ready in ${secondsText(f.cooldownLeftTicks, tickRate)})`
        : `${f.cooldown} recharging after the queued release`,
    );
  }
  if (f.inactive) parts.push(`${f.inactive} no longer in play`);
  return parts.join(', ');
}

/** H with no eligible unit: no command is issued; explain why and what to do. */
export function holdNothingText(f: HoldFilter, tickRate: number, cooldownSeconds: number): string {
  const skipped = skippedText(f, tickRate);
  let hint = '';
  if (f.morphQueued > 0 && f.transforming === 0) {
    hint =
      ' The queued Morph has not started: press Space, wait about 1 s for the solid discs, then press H.';
  } else if (f.transforming > 0) {
    hint = ' Hold works only on finished Blockers — wait for the solid disc.';
  } else if (f.cooldown > 0 && f.holding === 0 && f.holdQueued === 0) {
    hint = ` A Blocker can Hold again ${cooldownSeconds} s after its last Hold ended.`;
  } else if (f.holding > 0 || f.holdQueued > 0) {
    hint = '';
  } else if (f.racers > 0) {
    hint = ' Hold works only on finished Blockers (solid discs): press B first.';
  }
  return `Nothing to Hold. Skipped: ${skipped || 'none'}.${hint}`;
}

export function holdIssuedText(
  n: number,
  f: HoldFilter,
  paused: boolean,
  holdSeconds: number,
  tickRate: number,
): string {
  const who = plural(n, 'Blocker', 'Blockers');
  const head = paused
    ? `Hold queued for ${who} — it starts when you press Space.`
    : `Hold sent to ${who} (${holdSeconds} s).`;
  const skipped = skippedText(f, tickRate);
  return skipped ? `${head} Skipped: ${skipped}.` : head;
}

export function morphIssuedText(racers: number, room: number, paused: boolean): string {
  const who = plural(racers, 'Racer', 'Racers');
  const roomText =
    room > 0
      ? `room for up to ${plural(room, 'more Blocker', 'more Blockers')}`
      : 'no Blocker room left';
  const head = paused
    ? `Morph queued for ${who} (${roomText}) — it happens when you press Space.`
    : `Morph sent for ${who} (${roomText}).`;
  return head;
}

const capText = (capFraction: number, minRacers: number): string =>
  `${Math.round(capFraction * 100)}% of your army, ${plural(minRacers, 'Racer', 'Racers')} must remain`;

/** One line for a Morph record (queued, not applied, or confirmed + current progress). */
export function morphRecordText(
  rec: MorphRecord,
  paused: boolean,
  capFraction: number,
  minRacers: number,
): string {
  const id = `Morph #${rec.command.seq}`;
  if (rec.phase === 'queued') {
    return paused ? `${id}: queued — press Space.` : `${id}: sent…`;
  }
  if (rec.phase === 'notApplied') return `${id}: not applied (the match was already decided).`;
  const c = rec.confirmed!;
  const parts: string[] = [];
  if (c.accepted === 0) parts.push(`${id}: none started`);
  else parts.push(`${id}: ${c.accepted} of ${c.requested} started transforming`);
  const not: string[] = [];
  if (c.capacity)
    not.push(`${c.capacity} over the Blocker limit (${capText(capFraction, minRacers)})`);
  if (c.keepOut) not.push(`${c.keepOut} too close to the egg`);
  if (c.already) not.push(`${c.already} already Blockers or transforming`);
  let text = parts[0];
  if (not.length) text += `; ${not.join('; ')}`;
  text += '.';
  if (c.accepted > 0) {
    if (!rec.attributed) {
      text += ' Per-unit progress unavailable.';
    } else {
      const prog: string[] = [];
      if (rec.pending) prog.push(`${rec.pending} transforming…`);
      if (rec.completed)
        prog.push(`${plural(rec.completed, 'became a Blocker', 'became Blockers')}`);
      if (rec.rolledBack) {
        prog.push(
          `${rec.rolledBack} could not grow (no room around it) and turned back into ${rec.rolledBack === 1 ? 'a Racer' : 'Racers'}`,
        );
      }
      if (prog.length) text += ` ${prog.join(', ')}.`;
    }
  }
  return text;
}

/** One line for a Hold record. */
export function holdRecordText(
  rec: HoldRecord,
  paused: boolean,
  tick: number,
  tickRate: number,
): string {
  const id = `Hold #${rec.command.seq}`;
  if (rec.phase === 'queued') {
    return paused ? `${id}: queued — press Space.` : `${id}: sent…`;
  }
  if (rec.phase === 'notApplied') return `${id}: not applied (the match was already decided).`;
  const c = rec.confirmed!;
  const bits: string[] = [];
  if (c.accepted === 0) bits.push(`${id}: none started holding`);
  else bits.push(`${id}: ${plural(c.accepted, 'Blocker', 'Blockers')} started holding`);
  const rej: string[] = [];
  if (c.already) rej.push(`${c.already} already holding`);
  if (c.cooldown) rej.push(`${c.cooldown} recharging`);
  if (c.keepOut) rej.push(`${c.keepOut} too close to the egg`);
  let text = bits[0];
  if (rej.length) text += `; ${rej.join('; ')}`;
  text += '.';
  const now: string[] = [];
  if (rec.holdingNow)
    now.push(`${rec.holdingNow} holding (${secondsText(rec.until - tick, tickRate)} left)`);
  if (rec.releasedSameTick) now.push(`${rec.releasedSameTick} released at once by your next order`);
  if (rec.released) now.push(`${rec.released} released`);
  if (rec.expired) now.push(`${rec.expired} ended (time up)`);
  if (now.length) text += ` Now: ${now.join(', ')}.`;
  return text;
}

export function resumeText(n: number, paused: boolean): string {
  const head = paused ? `Release queued for ${n}.` : `Released ${n}.`;
  return `${head} Blockers stay Blockers and guard where they stand; Racers rejoin the race.`;
}

export function moveText(
  n: number,
  holding: number,
  paused: boolean,
  cooldownSeconds: number,
): string {
  const head = paused ? `Move queued for ${n}.` : `Moving ${n}.`;
  return holding > 0
    ? `${head} ${plural(holding, 'holding Blocker was', 'holding Blockers were')} released (Hold recharges for ${cooldownSeconds} s).`
    : head;
}
