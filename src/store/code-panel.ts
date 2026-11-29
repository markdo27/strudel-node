import { create } from 'zustand';

/** CODE panel: open or shut and how tall, kept between visits. */

export const CODE_PANEL_OPEN_KEY = 'strudel-node:code-open';
export const CODE_PANEL_HEIGHT_KEY = 'strudel-node:code-height';
export const DEFAULT_CODE_HEIGHT = 260;
/** Room for the tab row and four lines of code. */
export const MIN_CODE_HEIGHT = 140;
/** The workspace above keeps at least this much. */
export const MIN_WORKSPACE_ABOVE = 220;
export const CODE_HEIGHT_KEY_STEP = 24;
export const CODE_HEIGHT_KEY_STEP_LARGE = 96;

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** Keep the panel between its minimum and what leaves the canvas or grid usable above it. */
export function clampCodeHeight(height: number, available: number): number {
  const safe = Number.isFinite(height) ? height : DEFAULT_CODE_HEIGHT;
  const max = Number.isFinite(available) && available > 0 ? available - MIN_WORKSPACE_ABOVE : Number.POSITIVE_INFINITY;
  return Math.round(Math.max(MIN_CODE_HEIGHT, Math.min(max, safe)));
}

export function readCodeHeight(store: Storage | null = storage()): number {
  try {
    const saved = Number.parseFloat(store?.getItem(CODE_PANEL_HEIGHT_KEY) ?? '');
    return Number.isFinite(saved) && saved >= MIN_CODE_HEIGHT ? saved : DEFAULT_CODE_HEIGHT;
  } catch {
    return DEFAULT_CODE_HEIGHT;
  }
}

export function readCodeOpen(store: Storage | null = storage()): boolean {
  try {
    return store?.getItem(CODE_PANEL_OPEN_KEY) === '1';
  } catch {
    return false;
  }
}

function save(key: string, value: string, store: Storage | null = storage()): void {
  try {
    store?.setItem(key, value);
  } catch {
    // Private mode or a full quota: the panel opens with its defaults next time.
  }
}

interface CodePanelState {
  open: boolean;
  height: number;
  toggle: () => void;
  setOpen: (open: boolean) => void;
  /** Live while dragging; `persist` once the drag ends. */
  setHeight: (height: number, persist?: boolean) => void;
}

export const useCodePanel = create<CodePanelState>((set) => ({
  open: readCodeOpen(),
  height: readCodeHeight(),
  toggle: () =>
    set((state) => {
      save(CODE_PANEL_OPEN_KEY, state.open ? '0' : '1');
      return { open: !state.open };
    }),
  setOpen: (open) => {
    save(CODE_PANEL_OPEN_KEY, open ? '1' : '0');
    set({ open });
  },
  setHeight: (height, persist = false) => {
    if (persist) save(CODE_PANEL_HEIGHT_KEY, String(Math.round(height)));
    set({ height });
  },
}));
