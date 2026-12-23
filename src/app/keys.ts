/**
 * Keyboard shortcuts (pure mapping, unit-tested). Shortcuts never fire while
 * typing in a form field, with modifier keys held (browser shortcuts stay
 * intact), or on auto-repeat. Space on a focused button presses that button
 * (standard keyboard activation) instead of toggling pause.
 *
 * Reserved for Phase 1C (deliberately unmapped now): A = resume autonomy.
 * Note: architecture.md proposes H = hold for 1C; H is help in 1B.4, so 1C
 * must pick one (see TASKS 1C).
 */
export type KeyAction =
  | 'togglePause'
  | 'restart'
  | 'newSeed'
  | 'toggleDebug'
  | 'toggleHelp'
  | 'toggleSettings'
  | 'toggleFullscreen'
  | 'close';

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
export const RESERVED_KEYS: readonly string[] = ['KeyA'];

const TYPING_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);
/** Focused elements that Space / Enter must activate natively (keyboard accessibility). */
const ACTIVATABLE_TAGS = new Set(['BUTTON', 'A', 'SUMMARY']);

export function isTypingTarget(e: KeyInput): boolean {
  return e.targetEditable === true || (e.targetTag !== undefined && TYPING_TAGS.has(e.targetTag));
}

export function keyAction(e: KeyInput): KeyAction | null {
  if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return null;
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
      return 'newSeed';
    case 'KeyD':
      return 'toggleDebug';
    case 'KeyH':
      return 'toggleHelp';
    case 'KeyS':
      return 'toggleSettings';
    case 'KeyF':
      return 'toggleFullscreen';
    default:
      return e.key === '?' ? 'toggleHelp' : null;
  }
}
