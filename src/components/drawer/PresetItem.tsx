import { memo, useSyncExternalStore, type DragEvent } from 'react';
import { previewState, type PreviewPhase } from '../../audio/preview-state';
import { PRESET_DRAG_MIME } from '../graph/splice';
import { releaseFocusAfterPointerClick } from '../keyboard';
import { DRAWER_LABELS } from '../ui-labels';
import { addDrawerItem, toggleDrawerPreview, type FxTarget } from './drawer-actions';
import type { DrawerItem } from './preset-catalog';

interface PresetItemProps {
  item: DrawerItem;
  stageId: string | undefined;
  stageLabel: string;
  /** Where an effect goes; null puts it on the stage like before. Ignored for sounds and kits. */
  fxTarget?: FxTarget | null;
}

interface AddButtonText {
  label: string;
  title: string;
  disabled: boolean;
}

function addButtonText(
  item: DrawerItem,
  stageId: string | undefined,
  stageLabel: string,
  fxTarget: FxTarget | null,
): AddButtonText {
  if (item.kind === 'fx' && fxTarget) {
    return { label: DRAWER_LABELS.addFxTo(fxTarget.label), title: DRAWER_LABELS.addFxTitle(fxTarget.label), disabled: false };
  }
  return { label: DRAWER_LABELS.addTo(stageLabel), title: DRAWER_LABELS.addTitle(stageLabel), disabled: !stageId };
}

function previewTitle(item: DrawerItem, phase: PreviewPhase): string {
  if (phase === 'playing') return DRAWER_LABELS.stopPreviewTitle;
  if (phase === 'loading') return DRAWER_LABELS.loadingPreviewTitle;
  if (item.kind === 'fx') return DRAWER_LABELS.previewFxTitle;
  return item.kind === 'kit' ? DRAWER_LABELS.previewKitTitle : DRAWER_LABELS.previewTitle;
}

/** This row's preview phase; other rows previewing read as idle, so only one row re-renders. */
function usePreviewPhase(key: string): PreviewPhase {
  return useSyncExternalStore(previewState.subscribe, () => {
    const snapshot = previewState.get();
    return snapshot.key === key ? snapshot.phase : 'idle';
  });
}

/** Three small level bars beside the name while the row plays. */
function PreviewBars() {
  return (
    <span className="preview-bars" aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

function onDragStart(event: DragEvent<HTMLLIElement>, id: string): void {
  event.dataTransfer.setData(PRESET_DRAG_MIME, id);
  event.dataTransfer.effectAllowed = 'copy';
}

/** One preset or kit in the drawer as a slim row: name, type, preview and +. The description is the tooltip. */
function PresetItemView({ item, stageId, stageLabel, fxTarget = null }: PresetItemProps) {
  const canPreview = item.previewPresetId !== null;
  const add = addButtonText(item, stageId, stageLabel, fxTarget);
  const fxAfterId = item.kind === 'fx' ? fxTarget?.id : undefined;
  const phase = usePreviewPhase(item.id);
  const active = phase !== 'idle';
  return (
    <li
      className={`preset-item kind-${item.kind}${active ? ` is-previewing is-${phase}` : ''}`}
      data-preset-id={item.id}
      data-kind={item.kind}
      data-preview={phase}
      title={item.description}
      draggable={true}
      onDragStart={(event) => onDragStart(event, item.id)}
    >
      <span className="preset-name">{item.name}</span>
      {active ? <PreviewBars /> : null}
      <span className="preset-tag">{item.tag}</span>
      <button
        type="button"
        className="btn preset-preview"
        data-action="preview"
        disabled={!canPreview}
        title={previewTitle(item, phase)}
        aria-label={active ? DRAWER_LABELS.stopPreviewLabel(item.name) : DRAWER_LABELS.previewLabel(item.name)}
        aria-pressed={active}
        onClick={(event) => {
          toggleDrawerPreview(item);
          releaseFocusAfterPointerClick(event);
        }}
      >
        <span aria-hidden="true">{active ? DRAWER_LABELS.stopPreview : DRAWER_LABELS.preview}</span>
      </button>
      <button
        type="button"
        className="btn preset-add"
        data-action="add"
        disabled={add.disabled}
        title={add.title}
        aria-label={add.label}
        onClick={(event) => {
          addDrawerItem(item, stageId, fxAfterId);
          releaseFocusAfterPointerClick(event);
        }}
      >
        <span aria-hidden="true">{DRAWER_LABELS.add}</span>
      </button>
    </li>
  );
}

export const PresetItem = memo(PresetItemView);
