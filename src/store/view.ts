import { create } from 'zustand';

/**
 * TRACKS shows the song structure; SOUND is the card canvas where each sound gets shaped;
 * SPLIT shows both side by side (SOUND on the left, TRACKS on the right).
 */
export type StudioView = 'tracks' | 'split' | 'sound';
/** One screen at a time: where SPLIT goes back to. */
export type SingleView = Exclude<StudioView, 'split'>;

export const VIEW_KEY = 'strudel-node:view';
const DEFAULT_VIEW: StudioView = 'tracks';
const VIEWS: readonly StudioView[] = ['tracks', 'split', 'sound'];

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

function isStudioView(value: unknown): value is StudioView {
  return typeof value === 'string' && (VIEWS as readonly string[]).includes(value);
}

export function readSavedView(store: Storage | null = storage()): StudioView {
  try {
    const saved = store?.getItem(VIEW_KEY);
    return isStudioView(saved) ? saved : DEFAULT_VIEW;
  } catch {
    return DEFAULT_VIEW;
  }
}

function saveView(view: StudioView, store: Storage | null = storage()): void {
  try {
    store?.setItem(VIEW_KEY, view);
  } catch {
    // Private mode or a full quota: the app simply opens on the default screen next time.
  }
}

function singleOf(view: StudioView, fallback: SingleView): SingleView {
  return view === 'split' ? fallback : view;
}

interface ViewState {
  view: StudioView;
  /** The last one-screen view, so leaving SPLIT goes back to it. */
  lastSingle: SingleView;
  /** A card the SOUND canvas should centre on when it opens, then forget. */
  focusNodeId: string | null;
  /** Bumped to ask the SOUND canvas to fit all cards (entering SPLIT, a divider drag). */
  fitRequest: number;
  setView: (view: StudioView) => void;
  /** SPLIT on, or back to the last single screen. */
  toggleSplit: () => void;
  /** Show the song grid: SPLIT already shows it, otherwise open TRACKS. */
  showTracks: () => void;
  /** Show one card on the canvas (a row name clicked in TRACKS). SPLIT stays SPLIT. */
  showNode: (nodeId: string) => void;
  clearFocusNode: () => void;
  requestCanvasFit: () => void;
}

export const useViewStore = create<ViewState>((set, get) => {
  const initial = readSavedView();
  const go = (view: StudioView, extra: Partial<ViewState> = {}) => {
    saveView(view);
    set((state) => ({ view, lastSingle: singleOf(view, state.lastSingle), ...extra }));
  };
  return {
    view: initial,
    lastSingle: singleOf(initial, 'tracks'),
    focusNodeId: null,
    fitRequest: 0,
    setView: (view) => go(view),
    toggleSplit: () => {
      const { view, lastSingle } = get();
      go(view === 'split' ? lastSingle : 'split');
    },
    showTracks: () => {
      if (get().view !== 'split') go('tracks');
    },
    showNode: (nodeId) => {
      const view = get().view === 'split' ? 'split' : 'sound';
      go(view, { focusNodeId: nodeId });
    },
    clearFocusNode: () => set({ focusNodeId: null }),
    requestCanvasFit: () => set((state) => ({ fitRequest: state.fitRequest + 1 })),
  };
});

/**
 * Re-frame the canvas once the layout has settled (two frames), for changes that resize it
 * after this call: the CODE panel opening, closing or snapping back to its default height.
 */
export function requestCanvasFitAfterLayout(): void {
  const fit = () => useViewStore.getState().requestCanvasFit();
  if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
    fit();
    return;
  }
  window.requestAnimationFrame(() => window.requestAnimationFrame(fit));
}
