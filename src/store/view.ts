import { create } from 'zustand';

/** TRACKS shows the song structure; SOUND is the card canvas where each sound gets shaped. */
export type StudioView = 'tracks' | 'sound';

export const VIEW_KEY = 'strudel-node:view';
const DEFAULT_VIEW: StudioView = 'tracks';

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readSavedView(store: Storage | null = storage()): StudioView {
  try {
    const saved = store?.getItem(VIEW_KEY);
    return saved === 'sound' || saved === 'tracks' ? saved : DEFAULT_VIEW;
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

interface ViewState {
  view: StudioView;
  /** A card the SOUND canvas should centre on when it opens, then forget. */
  focusNodeId: string | null;
  setView: (view: StudioView) => void;
  /** Open SOUND and centre on one card (a row name clicked in TRACKS). */
  showNode: (nodeId: string) => void;
  clearFocusNode: () => void;
}

export const useViewStore = create<ViewState>((set) => ({
  view: readSavedView(),
  focusNodeId: null,
  setView: (view) => {
    saveView(view);
    set({ view });
  },
  showNode: (nodeId) => {
    saveView('sound');
    set({ view: 'sound', focusNodeId: nodeId });
  },
  clearFocusNode: () => set({ focusNodeId: null }),
}));
