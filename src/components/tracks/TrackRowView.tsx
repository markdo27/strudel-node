import { memo, useRef } from 'react';
import type { StageSpan, TrackRow } from '../../model/arrangement';
import type { StudioNode } from '../../model/schema';
import { usePatchStore } from '../../store/usePatchStore';
import { useViewStore } from '../../store/view';
import { roleKeyForNode, roleKeyForRole, roleStyle } from '../role-colors';
import { useFrameListener } from '../visual-bus';
import { LevelFader } from './LevelFader';
import { readLevelDb } from './track-level';
import { TrackCell } from './TrackCell';
import { TRACKS_LABELS as L } from './tracks-labels';
import { TrackOrderHandle, TRACK_DRAG_TYPE, type TrackOrderControls } from './TrackOrderHandle';

export interface TrackRowViewProps {
  row: TrackRow;
  node: StudioNode | undefined;
  spans: readonly StageSpan[];
  tapIds: readonly (readonly string[])[];
  preferredTapId: string;
  focusStageId: string;
  selected: boolean;
  orderControls: TrackOrderControls;
}

function playingCell(rowEl: HTMLElement, stageId: string): HTMLElement | null {
  const cells = rowEl.querySelectorAll<HTMLElement>('.track-cell.on');
  return Array.from(cells).find((cell) => cell.dataset.stage === stageId) ?? null;
}

/** Hits light the row dot and the cell that is playing. Written to CSS variables, never to React state. */
function useRowLife(rowId: string) {
  const rowRef = useRef<HTMLDivElement>(null);
  const litCell = useRef<HTMLElement | null>(null);
  useFrameListener((frame) => {
    const rowEl = rowRef.current;
    if (!rowEl) return;
    const pulse = frame.playing ? (frame.activeVoicePulses[rowId] ?? 0) : 0;
    rowEl.style.setProperty('--pulse', pulse.toFixed(3));
    const cell = frame.playing ? playingCell(rowEl, frame.currentStageId) : null;
    if (litCell.current && litCell.current !== cell) litCell.current.classList.remove('playing');
    if (cell) cell.classList.add('playing');
    litCell.current = cell;
  });
  return rowRef;
}

function MuteSolo({ row }: { row: TrackRow }) {
  const store = usePatchStore.getState;
  return (
    <span className="track-row-tools">
      <button
        type="button"
        className={`track-icon ${row.muted ? 'on' : ''}`}
        aria-pressed={row.muted}
        aria-label={L.muteTitle(row.label)}
        title={L.muteTitle(row.label)}
        onClick={() => store().toggleNodeMute(row.id)}
      >
        {L.mute}
      </button>
      <button
        type="button"
        className={`track-icon ${row.solo ? 'on' : ''}`}
        aria-pressed={row.solo}
        aria-label={L.soloTitle(row.label)}
        title={L.soloTitle(row.label)}
        onClick={() => store().toggleNodeSolo(row.id)}
      >
        {L.solo}
      </button>
    </span>
  );
}

function RowHeader({ row, node, selected, orderControls }: { row: TrackRow; node: StudioNode | undefined; selected: boolean; orderControls: TrackOrderControls }) {
  return (
    <div
      className={['track-row-head', `role-${row.role}`, selected ? 'selected' : ''].filter(Boolean).join(' ')}
      role="rowheader"
      onPointerDown={() => usePatchStore.getState().setSelectedNode(row.id)}
    >
      <TrackOrderHandle id={row.id} name={row.label} controls={orderControls} />
      <button
        type="button"
        className="track-row-name"
        title={L.openRow(row.label)}
        onClick={() => useViewStore.getState().showNode(row.id)}
      >
        <span className="track-row-dot" aria-hidden="true" />
        <span className="track-row-label">{row.label}</span>
      </button>
      {row.kind === 'fx' ? (
        <span className="track-tag" title={L.fxRowTitle}>
          {L.fxTag}
        </span>
      ) : (
        <>
          <LevelFader nodeId={row.id} name={row.label} db={readLevelDb(node)} />
          <MuteSolo row={row} />
        </>
      )}
    </div>
  );
}

/** One sound (or FX) across the song: its name, volume and mute/solo, then one cell per part. */
function TrackRowViewBase({ row, node, spans, tapIds, preferredTapId, focusStageId, selected, orderControls }: TrackRowViewProps) {
  const rowRef = useRowLife(row.id);
  const role = node ? roleKeyForNode(node) : roleKeyForRole(row.role);
  return (
    <div
      ref={rowRef}
      className={`track-row${orderControls.draggingId === row.id ? ' is-dragging' : ''}${orderControls.dropTargetId === row.id ? ' is-drop-target' : ''}`}
      role="row"
      data-track-id={row.id}
      style={roleStyle(role)}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes(TRACK_DRAG_TYPE)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        orderControls.onDragTarget(row.id);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) orderControls.onDragTarget(null);
      }}
      onDrop={(event) => {
        const sourceId = event.dataTransfer.getData(TRACK_DRAG_TYPE);
        if (!sourceId) return;
        event.preventDefault();
        orderControls.onMove(sourceId, row.id);
        orderControls.onDragEnd();
      }}
    >
      <RowHeader row={row} node={node} selected={selected} orderControls={orderControls} />
      {spans.map((span, index) => (
        <TrackCell
          key={span.id}
          row={row}
          stageId={span.id}
          stageLabel={span.label}
          tapIds={tapIds[index]}
          preferredTapId={preferredTapId}
          focused={span.id === focusStageId}
          bars={span.bars}
        />
      ))}
    </div>
  );
}

export const TrackRowView = memo(TrackRowViewBase);
