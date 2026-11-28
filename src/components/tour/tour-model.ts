import { create } from 'zustand';
import { useViewStore, type StudioView } from '../../store/view';
import { TOUR_LABELS, type TourStepText } from '../onboarding-labels';

export const TOUR_DONE_KEY = 'strudel-node:tour-done';

export interface TourStep {
  id: keyof typeof TOUR_LABELS.steps;
  /** CSS selector of the thing to point at. A missing anchor shows the card centred. */
  anchor: string;
  /** The screen the step needs; the tour switches to it. None keeps the current screen. */
  view?: StudioView;
  text: TourStepText;
}

const STEP_ANCHORS: ReadonlyArray<[TourStep['id'], string, StudioView | undefined]> = [
  ['tabs', '.view-tabs', 'tracks'],
  ['tracks', '.track-cell', 'tracks'],
  ['parts', '.track-stage', 'tracks'],
  ['drawer', '.preset-drawer', 'sound'],
  ['sound', '.react-flow__node-sound', 'sound'],
  ['play', '.play-btn', undefined],
  ['project', '.new-canvas-btn', undefined],
];

export const TOUR_STEPS: readonly TourStep[] = STEP_ANCHORS.map(([id, anchor, view]) => ({
  id,
  anchor,
  view,
  text: TOUR_LABELS.steps[id],
}));

/** Opens the screen a step points into, so its anchor is on screen. */
function showStepView(index: number): void {
  const view = TOUR_STEPS[index]?.view;
  if (view) useViewStore.getState().setView(view);
}

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function isTourDone(store: Storage | null = storage()): boolean {
  try {
    return store?.getItem(TOUR_DONE_KEY) === '1';
  } catch {
    return false;
  }
}

export function markTourDone(store: Storage | null = storage()): void {
  try {
    store?.setItem(TOUR_DONE_KEY, '1');
  } catch {
    // Private mode or a full quota: the tour simply shows again next visit.
  }
}

interface TourState {
  open: boolean;
  index: number;
  start: () => void;
  next: () => void;
  back: () => void;
  /** Close the tour and remember it, so it does not open by itself again. */
  finish: () => void;
}

export const useTourStore = create<TourState>((set, get) => ({
  open: false,
  index: 0,
  start: () => {
    showStepView(0);
    set({ open: true, index: 0 });
  },
  next: () => {
    const { index } = get();
    if (index >= TOUR_STEPS.length - 1) {
      get().finish();
      return;
    }
    showStepView(index + 1);
    set({ index: index + 1 });
  },
  back: () => {
    const index = Math.max(0, get().index - 1);
    showStepView(index);
    set({ index });
  },
  finish: () => {
    markTourDone();
    set({ open: false, index: 0 });
  },
}));

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

const GAP = 14;
const EDGE = 12;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

/**
 * Where the tour card goes: below the anchor when it fits, else above, else to the
 * right, always kept inside the window. No anchor puts it in the middle.
 */
export function placeTourCard(anchor: Rect | null, card: Size, viewport: Size): { left: number; top: number } {
  if (!anchor) {
    return { left: (viewport.width - card.width) / 2, top: (viewport.height - card.height) / 2 };
  }
  const centredLeft = clamp(anchor.left + anchor.width / 2 - card.width / 2, EDGE, viewport.width - card.width - EDGE);
  const below = anchor.top + anchor.height + GAP;
  if (below + card.height <= viewport.height - EDGE) return { left: centredLeft, top: below };
  const above = anchor.top - GAP - card.height;
  if (above >= EDGE) return { left: centredLeft, top: above };
  const right = anchor.left + anchor.width + GAP;
  const top = clamp(anchor.top, EDGE, viewport.height - card.height - EDGE);
  if (right + card.width <= viewport.width - EDGE) return { left: right, top };
  return { left: clamp(anchor.left - GAP - card.width, EDGE, viewport.width - card.width - EDGE), top };
}
