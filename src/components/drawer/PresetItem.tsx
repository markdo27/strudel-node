import { memo, type DragEvent } from 'react';
import { PRESET_DRAG_MIME } from '../graph/splice';
import { DRAWER_LABELS } from '../ui-labels';
import { addDrawerItem, previewDrawerItem } from './drawer-actions';
import type { DrawerItem } from './preset-catalog';

interface PresetItemProps {
  item: DrawerItem;
  stageId: string | undefined;
  stageLabel: string;
}

function previewTitle(item: DrawerItem): string {
  if (item.kind === 'fx') return DRAWER_LABELS.previewFxTitle;
  return item.kind === 'kit' ? DRAWER_LABELS.previewKitTitle : DRAWER_LABELS.previewTitle;
}

function onDragStart(event: DragEvent<HTMLLIElement>, id: string): void {
  event.dataTransfer.setData(PRESET_DRAG_MIME, id);
  event.dataTransfer.effectAllowed = 'copy';
}

/** One preset or kit in the drawer: name, plain description, a 1-bar preview and + Add. */
function PresetItemView({ item, stageId, stageLabel }: PresetItemProps) {
  const canPreview = item.previewPresetId !== null;
  return (
    <li
      className={`preset-item kind-${item.kind}`}
      data-preset-id={item.id}
      data-kind={item.kind}
      draggable={true}
      onDragStart={(event) => onDragStart(event, item.id)}
    >
      <div className="preset-item-head">
        <span className="preset-name">{item.name}</span>
        <span className="preset-tag">{item.tag}</span>
      </div>
      <p className="preset-desc">{item.description}</p>
      <div className="preset-actions">
        <button
          type="button"
          className="btn preset-preview"
          data-action="preview"
          disabled={!canPreview}
          title={previewTitle(item)}
          onClick={() => previewDrawerItem(item)}
        >
          {DRAWER_LABELS.preview}
        </button>
        <button
          type="button"
          className="btn preset-add"
          data-action="add"
          disabled={!stageId}
          title={DRAWER_LABELS.addTitle(stageLabel)}
          onClick={() => addDrawerItem(item, stageId)}
        >
          {DRAWER_LABELS.addTo(stageLabel)}
        </button>
      </div>
    </li>
  );
}

export const PresetItem = memo(PresetItemView);
