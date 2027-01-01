/**
 * Strict activation of the Blockers prototypes.
 *
 * A prototype is active only when ALL hold:
 * - main.ts allows the variant (development for both, Pages for B.1 only);
 * - the URL has exactly one `blockers` parameter whose value is exactly "1"
 *   (Checkpoint B legacy prototype) or "2" (Checkpoint B.1 teleporting
 *   Blockers);
 * - the parsed mode is the player match.
 */
export const BLOCKERS_PARAM = 'blockers';

export type PrototypeVariant = 'legacy' | 'b1';

export interface BlockersFlag {
  readonly active: boolean;
  /** Why the prototype stayed off although a `blockers` parameter was given (else null). */
  readonly reason: string | null;
}

export interface PrototypeFlag {
  readonly variant: PrototypeVariant | null;
  readonly reason: string | null;
}

const VALUES: Readonly<Record<string, PrototypeVariant>> = { '1': 'legacy', '2': 'b1' };

/** Which prototype (if any) the URL selects. */
export function prototypeFlag(search: string, mode: string): PrototypeFlag {
  const values = new URLSearchParams(search).getAll(BLOCKERS_PARAM);
  if (values.length === 0) return { variant: null, reason: null };
  if (values.length > 1) {
    return { variant: null, reason: 'Blockers prototype off: blockers= given more than once.' };
  }
  const variant = Object.hasOwn(VALUES, values[0]) ? VALUES[values[0]] : null;
  if (variant === null) {
    return {
      variant: null,
      reason: 'Blockers prototype off: use exactly blockers=1 (Checkpoint B) or blockers=2 (B.1).',
    };
  }
  if (mode !== 'match') {
    return { variant: null, reason: 'Blockers prototype off: it needs mode=match.' };
  }
  return { variant, reason: null };
}

/** The legacy Checkpoint B flag: active only for exactly `blockers=1` (unchanged semantics). */
export function blockersFlag(search: string, mode: string): BlockersFlag {
  const values = new URLSearchParams(search).getAll(BLOCKERS_PARAM);
  if (values.length === 0) return { active: false, reason: null };
  if (values.length > 1) {
    return { active: false, reason: 'Blockers prototype off: blockers= given more than once.' };
  }
  if (values[0] !== '1') {
    return { active: false, reason: 'Blockers prototype off: use exactly blockers=1.' };
  }
  if (mode !== 'match') {
    return { active: false, reason: 'Blockers prototype off: it needs mode=match.' };
  }
  return { active: true, reason: null };
}

/** The search string without any `blockers` parameter (so the URL parser does not warn). */
export function stripBlockersParam(search: string): string {
  const params = new URLSearchParams(search);
  if (!params.has(BLOCKERS_PARAM)) return search;
  params.delete(BLOCKERS_PARAM);
  const s = params.toString();
  return s ? `?${s}` : '';
}

/** Re-appends `blockers=<value>` to a canonical search string (URL kept while a prototype is active). */
export function withBlockersParam(search: string, value: '1' | '2' = '1'): string {
  return search ? `${search}&${BLOCKERS_PARAM}=${value}` : `?${BLOCKERS_PARAM}=${value}`;
}
