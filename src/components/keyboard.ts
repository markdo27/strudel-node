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

/** Things that Space (or Enter) activates natively. Space must stay theirs. */
const ACTIVATABLE_SELECTOR = [
  'button',
  'a[href]',
  'summary',
  '[role="button"]',
  '[role="checkbox"]',
  '[role="switch"]',
  '[role="tab"]',
  '[role="menuitem"]',
  '[role="option"]',
  '[role="radio"]',
  '.st',
].join(', ');

/** Any control a user can operate: activatable things plus form fields and their labels. */
export const CONTROL_SELECTOR = `${ACTIVATABLE_SELECTOR}, a, select, input, textarea, label`;

const DIALOG_SELECTOR = '[role="dialog"], [role="alertdialog"], dialog';
const OPEN_MODAL_SELECTOR = '[role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"], dialog[open]';

function asElement(target: EventTarget | null): Element | null {
  if (!target || typeof (target as Element).closest !== 'function') return null;
  return target as Element;
}

/** Shortcuts never fire while the user is typing or choosing in a form control. */
export function isEditableTarget(target: EventTarget | null): boolean {
  const element = asElement(target) as HTMLElement | null;
  if (!element) return false;
  if (EDITABLE_TAGS.has(element.tagName)) return true;
  if (element.isContentEditable) return true;
  return element.closest('input, select, textarea, [contenteditable=""], [contenteditable="true"]') !== null;
}

/** True for a button, link, step cell, slider or text box (or anything inside one). */
export function isControlTarget(target: EventTarget | null): boolean {
  const element = asElement(target);
  if (!element) return false;
  return isEditableTarget(element) || element.closest(CONTROL_SELECTOR) !== null;
}

function isInsideDialog(target: EventTarget | null): boolean {
  return asElement(target)?.closest(DIALOG_SELECTOR) != null;
}

/** A modal dialog (the small-screen notice) owns the keyboard while it is open. */
export function hasOpenModal(root: ParentNode = document): boolean {
  return root.querySelector(OPEN_MODAL_SELECTOR) !== null;
}

/** True when a modal other than `own` is open, so `own` should leave its keys alone. */
export function hasOtherOpenModal(own: Element | null, root: ParentNode = document): boolean {
  return Array.from(root.querySelectorAll(OPEN_MODAL_SELECTOR)).some((modal) => modal !== own);
}

function isPageLevel(target: EventTarget | null): boolean {
  const element = asElement(target);
  return !element || element === document.body || element === document.documentElement;
}

/**
 * Space plays or stops only from the page, the empty canvas, or a card itself.
 * A focused button, link, step cell or slider keeps its own Space, and so does any dialog.
 */
export function shouldToggleOnSpace(target: EventTarget | null, root: ParentNode = document): boolean {
  if (hasOpenModal(root)) return false;
  if (isControlTarget(target)) return false;
  return !isInsideDialog(target);
}

/**
 * Delete removes the selection only when the canvas has the keyboard. Card controls
 * hand focus back to the page after a click, so the last pointer press counts too.
 */
export function canDeleteSelection(
  focusTarget: EventTarget | null,
  lastPointerTarget: EventTarget | null,
  root: ParentNode = document,
): boolean {
  if (hasOpenModal(root)) return false;
  const decisive = isPageLevel(focusTarget) ? lastPointerTarget : focusTarget;
  if (isControlTarget(decisive) || isInsideDialog(decisive)) return false;
  return true;
}

/**
 * A mouse click gives focus back to the page so the next Space plays. A keyboard press
 * (detail 0) keeps focus on the control so keyboard users do not lose their place.
 */
export function releaseFocusAfterPointerClick(event: { detail: number; currentTarget: EventTarget }): void {
  if (event.detail > 0) (event.currentTarget as HTMLElement).blur();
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
