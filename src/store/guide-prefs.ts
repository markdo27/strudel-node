import { create } from 'zustand';

/** How many times the player closed the guide strip, kept across visits. */
export const GUIDE_DISMISS_KEY = 'strudel-node:guide-dismissed';
/** After this many closes the guide strip stays hidden until "Show the guide" is picked. */
export const GUIDE_DISMISS_LIMIT = 2;

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readDismissCount(store: Storage | null = storage()): number {
  try {
    const saved = Number(store?.getItem(GUIDE_DISMISS_KEY) ?? 0);
    return Number.isFinite(saved) && saved > 0 ? Math.floor(saved) : 0;
  } catch {
    return 0;
  }
}

function saveDismissCount(count: number, store: Storage | null = storage()): void {
  try {
    if (count > 0) store?.setItem(GUIDE_DISMISS_KEY, String(count));
    else store?.removeItem(GUIDE_DISMISS_KEY);
  } catch {
    // Private mode or a full quota: the strip simply comes back next visit.
  }
}

interface GuidePrefsState {
  dismissCount: number;
  /** One more close of the guide strip. */
  recordDismiss: () => void;
  /** Bring the guide strip back (from the SET menu). */
  resetDismiss: () => void;
}

export const useGuidePrefs = create<GuidePrefsState>((set, get) => ({
  dismissCount: readDismissCount(),
  recordDismiss: () => {
    const next = get().dismissCount + 1;
    saveDismissCount(next);
    set({ dismissCount: next });
  },
  resetDismiss: () => {
    saveDismissCount(0);
    set({ dismissCount: 0 });
  },
}));

export function isGuideMuted(dismissCount: number): boolean {
  return dismissCount >= GUIDE_DISMISS_LIMIT;
}
