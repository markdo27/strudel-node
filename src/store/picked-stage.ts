import { create } from 'zustand';

/**
 * The part the user last picked by hand (a part header, a part chip, a number key).
 * The drawer adds to this part. Null until the first pick, so the drawer follows the music.
 * Not saved with the set: a fresh visit starts by following the music again.
 */
interface PickedStageState {
  pickedStageId: string | null;
  pickStage: (stageId: string) => void;
  clearPickedStage: () => void;
}

export const usePickedStage = create<PickedStageState>((set) => ({
  pickedStageId: null,
  pickStage: (stageId) => set({ pickedStageId: stageId }),
  clearPickedStage: () => set({ pickedStageId: null }),
}));
