import type { DragEvent, KeyboardEvent } from 'react';
import { TRACKS_LABELS as L } from './tracks-labels';

/** Distinct from part drags and preset drags, so dropping either cannot move a track. */
export const TRACK_DRAG_TYPE = 'application/x-strudel-track';

export interface TrackOrderControls {
  order: readonly string[];
  draggingId: string | null;
  dropTargetId: string | null;
  onDragStart: (id: string) => void;
  onDragTarget: (id: string | null) => void;
  onDragEnd: () => void;
  onMove: (sourceId: string, targetId: string) => void;
}

export function TrackOrderHandle({ id, name, controls }: { id: string; name: string; controls: TrackOrderControls }) {
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const index = controls.order.indexOf(id);
    const target = event.key === 'ArrowUp' ? index - 1 : event.key === 'ArrowDown' ? index + 1 : null;
    if (target === null) return;
    event.preventDefault();
    event.stopPropagation();
    const targetId = controls.order[target];
    if (targetId) controls.onMove(id, targetId);
  };
  const onDragStart = (event: DragEvent<HTMLButtonElement>) => {
    event.dataTransfer.setData(TRACK_DRAG_TYPE, id);
    event.dataTransfer.effectAllowed = 'move';
    controls.onDragStart(id);
  };
  return (
    <button
      type="button"
      className="track-order-handle"
      draggable={true}
      aria-label={L.reorderRow(name)}
      aria-description={L.reorderHint}
      aria-keyshortcuts="ArrowUp ArrowDown"
      title={L.reorderHint}
      onKeyDown={onKeyDown}
      onDragStart={onDragStart}
      onDragEnd={controls.onDragEnd}
    >
      <span aria-hidden="true">⠿</span>
    </button>
  );
}
