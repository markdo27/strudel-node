import { isControlTarget, isEditableTarget, type ShortcutKeyEvent } from '../keyboard';

/** Single-key shortcuts of the studio. Space, undo, redo and Delete live in keyboard.ts. */
export type StudioKeyAction =
  | { kind: 'part'; number: number }
  | { kind: 'step'; step: -1 | 1 }
  | { kind: 'mute' }
  | { kind: 'solo' }
  | { kind: 'view' }
  | { kind: 'split' }
  | { kind: 'code' }
  | { kind: 'search' }
  | { kind: 'help' };

/** A focused card on the SOUND canvas moves with the arrow keys, so arrows stay its own there. */
const ARROW_OWNER_SELECTOR = '.react-flow__node, [role="slider"], [role="separator"], [role="grid"], [role="menu"]';

function ownsArrows(target: EventTarget | null): boolean {
  if (isControlTarget(target)) return true;
  const element = target && typeof (target as Element).closest === 'function' ? (target as Element) : null;
  return element?.closest(ARROW_OWNER_SELECTOR) != null;
}

function digitOf(event: Pick<ShortcutKeyEvent, 'key' | 'code'>): number | null {
  const fromCode = /^(?:Digit|Numpad)([1-9])$/.exec(event.code);
  if (fromCode) return Number(fromCode[1]);
  return /^[1-9]$/.test(event.key) ? Number(event.key) : null;
}

const LETTER_ACTIONS: Readonly<Record<string, StudioKeyAction>> = {
  m: { kind: 'mute' },
  s: { kind: 'solo' },
  v: { kind: 'view' },
  b: { kind: 'split' },
  c: { kind: 'code' },
};

/**
 * The studio action a key press asks for, or null. Typing in a box, a held-down key and any
 * Ctrl, Cmd or Alt chord never count; Shift only counts for "?" (and "/", which some layouts type with Shift).
 */
export function resolveStudioKey(event: ShortcutKeyEvent, target: EventTarget | null): StudioKeyAction | null {
  if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return null;
  if (isEditableTarget(target)) return null;
  if (event.key === '?') return { kind: 'help' };
  if (event.key === '/') return { kind: 'search' };
  if (event.shiftKey) return null;
  const digit = digitOf(event);
  if (digit !== null) return { kind: 'part', number: digit };
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    if (ownsArrows(target)) return null;
    return { kind: 'step', step: event.key === 'ArrowLeft' ? -1 : 1 };
  }
  return LETTER_ACTIONS[event.key.toLowerCase()] ?? null;
}
