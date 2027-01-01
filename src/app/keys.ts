/**
 * Keyboard shortcuts (pure mapping, unit-tested). Shortcuts never fire while
 * typing in a form field, with modifier keys held (browser shortcuts stay
 * intact), or on auto-repeat. Space on a focused button presses that button
 * (standard keyboard activation) instead of toggling pause.
 *
 * Modes: 'simulation' (the 1B.4 demonstration) and 'match' (player control).
 * Match adds A = resume autonomy and Ctrl+A = select all friendly swimmers
 * (the only modifier shortcut; never while typing). N (new seed) is
 * simulation only.
 *
 * H is RESERVED for the future Hold command in both modes; help is `?`.
 */
export type KeyAction =
  | 'togglePause'
  | 'restart'
  | 'newSeed'
  | 'toggleDebug'
  | 'toggleHelp'
  | 'toggleSettings'
  | 'toggleFullscreen'
  | 'close'
  | 'selectAll'
  | 'resumeAutonomy';

export type KeyMode = 'simulation' | 'match';

export interface KeyInput {
  readonly key: string;
  readonly code: string;
  readonly repeat: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  readonly isComposing?: boolean | undefined;
  /** Tag name of the event target (e.g. 'INPUT'), if any. */
  readonly targetTag?: string | undefined;
  readonly targetEditable?: boolean | undefined;
}

/** Keys reserved for future gameplay; they map to nothing for now. */
export const RESERVED_KEYS: readonly string[] = ['KeyH'];

const TYPING_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);
/** Focused elements that Space / Enter must activate natively (keyboard accessibility). */
const ACTIVATABLE_TAGS = new Set(['BUTTON', 'A', 'SUMMARY']);

export function isTypingTarget(e: KeyInput): boolean {
  return e.targetEditable === true || (e.targetTag !== undefined && TYPING_TAGS.has(e.targetTag));
}

/**
 * True when an unmodified single-key shortcut may fire: not composing, no
 * Ctrl / Cmd / Alt, not typing in a field, not auto-repeat. The same guards
 * keyAction applies to its letter shortcuts (used by the development-only
 * Blockers prototype for B and H).
 */
export function plainShortcutAllowed(e: KeyInput): boolean {
  return !e.isComposing && !e.ctrlKey && !e.metaKey && !e.altKey && !isTypingTarget(e) && !e.repeat;
}

export function keyAction(e: KeyInput, mode: KeyMode = 'simulation'): KeyAction | null {
  if (e.isComposing) return null;
  // Ctrl/Cmd+A selects all friendly swimmers in a match (browser select-all elsewhere and while typing).
  if (
    mode === 'match' &&
    e.code === 'KeyA' &&
    (e.ctrlKey || e.metaKey) &&
    !e.altKey &&
    !isTypingTarget(e)
  ) {
    return e.repeat ? null : 'selectAll';
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  if (e.code === 'Escape' || e.key === 'Escape') return 'close';
  if (isTypingTarget(e) || e.repeat) return null;
  // A focused button is pressed with Space (or Enter); do not hijack it for pause.
  if (e.code === 'Space' && e.targetTag !== undefined && ACTIVATABLE_TAGS.has(e.targetTag)) {
    return null;
  }
  switch (e.code) {
    case 'Space':
      return 'togglePause';
    case 'KeyR':
      return 'restart';
    case 'KeyN':
      return mode === 'simulation' ? 'newSeed' : null;
    case 'KeyA':
      return mode === 'match' ? 'resumeAutonomy' : null;
    case 'KeyD':
      return 'toggleDebug';
    case 'KeyS':
      return 'toggleSettings';
    case 'KeyF':
      return 'toggleFullscreen';
    default:
      return e.key === '?' ? 'toggleHelp' : null;
  }
}
