import { usePatchStore } from '../../store/usePatchStore';
import { useCodePanel } from '../../store/code-panel';
import { useViewStore } from '../../store/view';
import { useDrawerUi } from '../drawer/drawer-ui';
import { launchPartBy, launchPartNumber } from '../tracks/launch-part';
import { useShortcutsOverlay } from './shortcuts-store';
import type { StudioKeyAction } from './studio-keys';

/** M on the picked sound mutes it; on a picked FX card it bypasses the FX. */
function muteSelected(): boolean {
  const store = usePatchStore.getState();
  const node = store.doc.nodes.find((n) => n.id === store.selectedNodeId);
  if (node?.kind === 'sound') store.toggleNodeMute(node.id);
  else if (node?.kind === 'fx') store.toggleFxBypass(node.id);
  else return false;
  return true;
}

function soloSelected(): boolean {
  const store = usePatchStore.getState();
  const node = store.doc.nodes.find((n) => n.id === store.selectedNodeId);
  if (node?.kind !== 'sound') return false;
  store.toggleNodeSolo(node.id);
  return true;
}

function toggleView(): boolean {
  const view = useViewStore.getState();
  view.setView(view.view === 'tracks' ? 'sound' : 'tracks');
  return true;
}

/** Runs one studio shortcut. True when the key did something, so its default is stopped. */
export function runStudioKey(action: StudioKeyAction): boolean {
  switch (action.kind) {
    case 'part':
      return launchPartNumber(action.number);
    case 'step':
      return launchPartBy(action.step);
    case 'mute':
      return muteSelected();
    case 'solo':
      return soloSelected();
    case 'view':
      return toggleView();
    case 'split':
      useViewStore.getState().toggleSplit();
      return true;
    case 'code':
      useCodePanel.getState().toggle();
      return true;
    case 'search':
      useDrawerUi.getState().focusSearch();
      return true;
    case 'help':
      useShortcutsOverlay.getState().toggle();
      return true;
  }
}
