import { useState, type DragEvent } from 'react';
import type { StageBars } from '../../model/schema';
import type { StageSpan } from '../../model/arrangement';
import { usePatchStore } from '../../store/usePatchStore';
import { partDisplayName } from '../display-names';
import { releaseFocusAfterPointerClick } from '../keyboard';
import { ENERGY_SEGMENTS, STAGE_BAR_OPTIONS, stageNumberLabel } from '../nodes/stage-logic';
import { STAGE_LABELS } from '../ui-labels';
import { launchPart } from './launch-part';
import { PartMenu } from './PartMenu';
import { PartNameInput } from './PartNameInput';
import { TrackRuler } from './TrackRuler';
import { TRACKS_LABELS as L } from './tracks-labels';

/** Carries the dragged stage id between column headers; nothing else uses this type. */
export const STAGE_DRAG_TYPE = 'application/x-strudel-stage';

const SEGMENTS = Array.from({ length: ENERGY_SEGMENTS }, (_, i) => i);

export interface StageHeaderProps {
  span: StageSpan;
  index: number;
  count: number;
  energy: number;
  focused: boolean;
  queued: boolean;
  stageOrder: readonly string[];
}

/** New song order with `movedId` placed where `targetId` is now. */
export function reorderedStages(order: readonly string[], movedId: string, targetId: string): string[] {
  const from = order.indexOf(movedId);
  const to = order.indexOf(targetId);
  if (from < 0 || to < 0 || from === to) return [...order];
  const next = order.filter((id) => id !== movedId);
  next.splice(to, 0, movedId);
  return next;
}

function moveBy(order: readonly string[], id: string, step: number): string[] {
  const target = order[order.indexOf(id) + step];
  return target ? reorderedStages(order, id, target) : [...order];
}

/** A column head on TRACKS: launch the part, set its length, move or remove it. */
export function StageHeader({ span, index, count, energy, focused, queued, stageOrder }: StageHeaderProps) {
  const store = usePatchStore.getState;
  const [renaming, setRenaming] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const onDrop = (event: DragEvent) => {
    const movedId = event.dataTransfer.getData(STAGE_DRAG_TYPE);
    if (!movedId) return;
    event.preventDefault();
    store().reorderStages(reorderedStages(stageOrder, movedId, span.id));
  };

  return (
    <div
      className={['track-stage', focused ? 'focus' : '', queued ? 'queued' : '', menuOpen ? 'menu-open' : '']
        .filter(Boolean)
        .join(' ')}
      role="columnheader"
      data-stage-id={span.id}
      draggable={!renaming}
      title={L.dragTitle}
      onDragStart={(event) => {
        event.dataTransfer.setData(STAGE_DRAG_TYPE, span.id);
        event.dataTransfer.effectAllowed = 'move';
      }}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes(STAGE_DRAG_TYPE)) event.preventDefault();
      }}
      onDrop={onDrop}
    >
      <div className="track-stage-top">
        {renaming ? (
          <PartNameInput stageId={span.id} label={span.label} onDone={() => setRenaming(false)} />
        ) : (
          <button
            type="button"
            className="track-stage-launch"
            aria-label={L.launch(span.label)}
            title={L.launchTitle}
            onClick={(event) => {
              launchPart(span.id);
              releaseFocusAfterPointerClick(event);
            }}
            onDoubleClick={() => setRenaming(true)}
          >
            <span className="track-stage-num">{stageNumberLabel(index + 1)}</span>
            <span className="track-stage-name">{partDisplayName(span.label)}</span>
          </button>
        )}
        {queued ? <span className="queued-tag">{STAGE_LABELS.next}</span> : null}
        {/* Shown on hover, keyboard focus or while open; still in the tab order. */}
        <PartMenu
          stageId={span.id}
          label={span.label}
          index={index}
          count={count}
          movedOrder={(step) => moveBy(stageOrder, span.id, step)}
          onOpenChange={setMenuOpen}
        />
      </div>
      <div className="track-stage-controls">
        <select
          className="track-bars"
          aria-label={STAGE_LABELS.barsSelect(span.label)}
          title={L.barsTitle}
          value={span.bars}
          onChange={(event) => store().updateStageBars(span.id, Number(event.currentTarget.value) as StageBars)}
        >
          {STAGE_BAR_OPTIONS.map((bars) => (
            <option key={bars} value={bars}>
              {bars}
            </option>
          ))}
        </select>
        <span className="track-bars-unit" aria-hidden="true">
          {L.barsUnit}
        </span>
      </div>
      <div className="energy" aria-label={STAGE_LABELS.energy(energy, ENERGY_SEGMENTS)}>
        {SEGMENTS.map((i) => (
          <div key={i} className={`eseg ${i < energy ? 'on' : ''}`} />
        ))}
      </div>
      <TrackRuler stageId={span.id} startBar={span.startBar} bars={span.bars} />
    </div>
  );
}
