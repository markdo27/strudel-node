import { memo, type DragEvent } from 'react';
import { PRESET_DRAG_MIME } from '../graph/splice';
import { DRAWER_LABELS } from '../ui-labels';
import { addDrawerItem, previewDrawerItem, type FxTarget } from './drawer-actions';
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

function previewTitle(item: DrawerItem): string {
  if (item.kind === 'fx') return DRAWER_LABELS.previewFxTitle;
  return item.kind === 'kit' ? DRAWER_LABELS.previewKitTitle : DRAWER_LABELS.previewTitle;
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
  return (
    <li
      className={`preset-item kind-${item.kind}`}
      data-preset-id={item.id}
      data-kind={item.kind}
      title={item.description}
      draggable={true}
      onDragStart={(event) => onDragStart(event, item.id)}
    >
      <span className="preset-name">{item.name}</span>
      <span className="preset-tag">{item.tag}</span>
      <button
        type="button"
        className="btn preset-preview"
        data-action="preview"
        disabled={!canPreview}
        title={previewTitle(item)}
        aria-label={DRAWER_LABELS.previewLabel(item.name)}
        onClick={() => previewDrawerItem(item)}
      >
        <span aria-hidden="true">{DRAWER_LABELS.preview}</span>
      </button>
      <button
        type="button"
        className="btn preset-add"
        data-action="add"
        disabled={add.disabled}
        title={add.title}
        aria-label={add.label}
        onClick={() => addDrawerItem(item, stageId, fxAfterId)}
      >
        <span aria-hidden="true">{DRAWER_LABELS.add}</span>
      </button>
    </li>
  );
}

export const PresetItem = memo(PresetItemView);
