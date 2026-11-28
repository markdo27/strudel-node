import { create } from 'zustand';

/** Whether the keyboard shortcuts list ("?") is open. */
interface ShortcutsOverlayState {
  open: boolean;
  show: () => void;
  hide: () => void;
  toggle: () => void;
}

export const useShortcutsOverlay = create<ShortcutsOverlayState>((set) => ({
  open: false,
  show: () => set({ open: true }),
  hide: () => set({ open: false }),
  toggle: () => set((state) => ({ open: !state.open })),
}));
