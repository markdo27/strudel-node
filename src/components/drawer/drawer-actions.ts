import { liveEngine } from '../../audio/live-engine';
import { usePatchStore } from '../../store/usePatchStore';
import { DRAWER_LABELS } from '../ui-labels';
import type { DrawerItem } from './preset-catalog';

/** + Add: the store places the card(s) clear of the others and wires them into the stage. One undo step. */
export function addDrawerItem(item: DrawerItem, stageId: string | undefined): string[] {
  const store = usePatchStore.getState();
  if (item.kind === 'kit') return stageId ? store.addTransitionKit(item.id, stageId) : [];
  const id = item.kind === 'fx' ? store.addFxFromPreset(item.id, stageId) : store.addSoundFromPreset(item.id, stageId);
  return id ? [id] : [];
}

/**
 * One bar of the sound through the live engine, in the set's tempo and key.
 * Called straight from the click so the engine can open audio inside the gesture.
 */
export function previewDrawerItem(item: DrawerItem): void {
  if (!item.previewPresetId) return;
  const { bpm, rootNote, scale } = usePatchStore.getState().doc.meta;
  liveEngine.previewPreset(item.previewPresetId, bpm, rootNote, scale).catch((error: unknown) => {
    console.error('[strudel-node] preview failed', error);
    usePatchStore.getState().showToast('warn', DRAWER_LABELS.previewFailed);
  });
}
