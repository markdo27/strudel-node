import { create } from 'zustand';

/** Whether the preset drawer is folded away, and a nudge for its search box to take the keyboard. */
interface DrawerUiState {
  collapsed: boolean;
  /** Goes up by one each time something (the "/" key) asks the search box for focus. */
  searchFocusTick: number;
  setCollapsed: (collapsed: boolean) => void;
  /** Opens the drawer if folded and puts the cursor in its search box. */
  focusSearch: () => void;
}

export const useDrawerUi = create<DrawerUiState>((set) => ({
  collapsed: false,
  searchFocusTick: 0,
  setCollapsed: (collapsed) => set({ collapsed }),
  focusSearch: () => set((state) => ({ collapsed: false, searchFocusTick: state.searchFocusTick + 1 })),
}));
