/** SPLIT: how much of the width the SOUND canvas (left pane) gets, kept between visits. */

export const SPLIT_RATIO_KEY = 'strudel-node:split-ratio';
export const DEFAULT_SPLIT_RATIO = 0.5;
/** The canvas still shows a sound and its FX card side by side. */
export const MIN_LEFT_PX = 360;
/** The song grid still shows the sound names and two compact parts. */
export const MIN_RIGHT_PX = 420;
/** One arrow key press moves the divider this far; Shift moves it further. */
export const SPLIT_KEY_STEP = 0.02;
export const SPLIT_KEY_STEP_LARGE = 0.1;

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Keep both panes at least their minimum width. When the window is too narrow for both
 * minimums, the panes share it evenly.
 */
export function clampSplitRatio(ratio: number, totalWidth: number): number {
  const safe = Number.isFinite(ratio) ? ratio : DEFAULT_SPLIT_RATIO;
  if (!Number.isFinite(totalWidth) || totalWidth <= 0) return Math.min(0.9, Math.max(0.1, safe));
  if (totalWidth < MIN_LEFT_PX + MIN_RIGHT_PX) return DEFAULT_SPLIT_RATIO;
  const min = MIN_LEFT_PX / totalWidth;
  const max = 1 - MIN_RIGHT_PX / totalWidth;
  return Math.min(max, Math.max(min, safe));
}

/** The ratio a pointer at `clientX` asks for, in a pane row that starts at `left` and is `width` wide. */
export function ratioFromPointer(clientX: number, left: number, width: number): number {
  if (!Number.isFinite(width) || width <= 0) return DEFAULT_SPLIT_RATIO;
  return (clientX - left) / width;
}

export function readSplitRatio(store: Storage | null = storage()): number {
  try {
    const saved = Number.parseFloat(store?.getItem(SPLIT_RATIO_KEY) ?? '');
    return Number.isFinite(saved) && saved > 0 && saved < 1 ? saved : DEFAULT_SPLIT_RATIO;
  } catch {
    return DEFAULT_SPLIT_RATIO;
  }
}

export function saveSplitRatio(ratio: number, store: Storage | null = storage()): void {
  try {
    store?.setItem(SPLIT_RATIO_KEY, String(Math.round(ratio * 1000) / 1000));
  } catch {
    // Private mode or a full quota: SPLIT opens at 50/50 next time.
  }
}
