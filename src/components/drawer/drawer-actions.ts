import { liveEngine } from '../../audio/live-engine';
import type { PatchDocument } from '../../model/schema';
import { usePatchStore } from '../../store/usePatchStore';
import { DRAWER_LABELS } from '../ui-labels';
import type { DrawerItem } from './preset-catalog';

/** The card an effect from the drawer goes after. */
export interface FxTarget {
  id: string;
  label: string;
}

/**
 * Where + Add puts an effect: right after the selected sound (or effect), else after the sound
 * added most recently (the last one in the set). Null when the set has no sounds yet.
 */
export function fxTargetFor(doc: PatchDocument, selectedNodeId: string | null): FxTarget | null {
  const selected = selectedNodeId ? doc.nodes.find((node) => node.id === selectedNodeId) : undefined;
  if (selected && (selected.kind === 'sound' || selected.kind === 'fx')) return { id: selected.id, label: selected.label };
  const sounds = doc.nodes.filter((node) => node.kind === 'sound');
  const last = sounds[sounds.length - 1];
  return last ? { id: last.id, label: last.label } : null;
}

/** + Add: the store places the card(s) clear of the others and wires them in. One undo step. */
export function addDrawerItem(item: DrawerItem, stageId: string | undefined, fxAfterId?: string): string[] {
  const store = usePatchStore.getState();
  if (item.kind === 'kit') return stageId ? store.addTransitionKit(item.id, stageId) : [];
  if (item.kind === 'fx') {
    const id = fxAfterId ? store.attachFxFromPreset(fxAfterId, item.id) : store.addFxFromPreset(item.id, stageId);
    return id ? [id] : [];
  }
  const id = store.addSoundFromPreset(item.id, stageId);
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
