/** Up and Down walk the drawer rows; Up from the first row goes back to the search box. */

const ROW_SELECTOR = '.preset-item';

function firstEnabledButton(row: Element, preferAction: string | null): HTMLButtonElement | null {
  const buttons = [...row.querySelectorAll<HTMLButtonElement>('button')].filter((button) => !button.disabled);
  return buttons.find((button) => button.dataset.action === preferAction) ?? buttons[0] ?? null;
}

/** Puts the keyboard on the first row with something to press. True when it found one. */
export function focusFirstRow(panel: HTMLElement | null): boolean {
  if (!panel) return false;
  for (const row of panel.querySelectorAll(ROW_SELECTOR)) {
    const button = firstEnabledButton(row, 'preview');
    if (button) {
      button.focus();
      return true;
    }
  }
  return false;
}

/**
 * Moves the keyboard one row up or down from the control that has it, keeping to the same kind
 * of button where it can. Returns 'top' when Up leaves the first row, 'moved' or 'none'.
 */
export function moveRowFocus(panel: HTMLElement, from: Element, step: -1 | 1): 'moved' | 'top' | 'none' {
  const row = from.closest(ROW_SELECTOR);
  if (!row) return 'none';
  const rows = [...panel.querySelectorAll(ROW_SELECTOR)];
  const action = from instanceof HTMLElement ? (from.dataset.action ?? null) : null;
  for (let index = rows.indexOf(row) + step; index >= 0 && index < rows.length; index += step) {
    const button = firstEnabledButton(rows[index], action);
    if (button) {
      button.focus();
      return 'moved';
    }
  }
  return step === -1 ? 'top' : 'none';
}
