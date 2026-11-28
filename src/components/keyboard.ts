export type ShortcutAction = 'togglePlay' | 'undo' | 'redo' | 'delete';

export interface ShortcutKeyEvent {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  repeat: boolean;
}

const EDITABLE_TAGS = new Set(['INPUT', 'SELECT', 'TEXTAREA']);

/** Shortcuts never fire while the user is typing or choosing in a form control. */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof (target as Element).closest !== 'function') return false;
  const element = target as HTMLElement;
  if (EDITABLE_TAGS.has(element.tagName)) return true;
  if (element.isContentEditable) return true;
  return element.closest('input, select, textarea, [contenteditable=""], [contenteditable="true"]') !== null;
}

export function isSpaceKey(event: Pick<ShortcutKeyEvent, 'key' | 'code'>): boolean {
  return event.code === 'Space' || event.key === ' ';
}

export function resolveShortcut(event: ShortcutKeyEvent): ShortcutAction | null {
  if (event.repeat) return null;
  const mod = event.ctrlKey || event.metaKey;
  if (isSpaceKey(event) && !mod && !event.altKey) return 'togglePlay';
  const key = event.key.toLowerCase();
  if (mod && !event.altKey && key === 'z') return event.shiftKey ? 'redo' : 'undo';
  if (event.ctrlKey && !event.metaKey && !event.altKey && key === 'y') return 'redo';
  if (!mod && !event.altKey && (event.key === 'Delete' || event.key === 'Backspace')) return 'delete';
  return null;
}
