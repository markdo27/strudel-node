import { useMemo, useRef, useState, useCallback, type CSSProperties } from 'react';
import { cellTapIds, listTrackRows, preferredTapId, stageSpans, type StageSpan } from '../../model/arrangement';
import { usePatchStore } from '../../store/usePatchStore';
import { AddStagePanel } from '../AddStagePanel';
import { useStableTopology } from '../graph/canvas-hooks';
import { resolveFocusStageId } from '../graph/highlight';
import { energySegments } from '../nodes/stage-logic';
import { useFrameListener, useTransportSnapshot } from '../visual-bus';
import { GhostRow, GridFiller } from './GridExtras';
import { StageHeader } from './StageHeader';
import { TrackRowView } from './TrackRowView';
import { TRACKS_LABELS as L } from './tracks-labels';
import type { TrackOrderControls } from './TrackOrderHandle';
import { gridColumns, gridRows, songClock } from './tracks-grid';
import { useScrollFade } from './use-scroll-fade';

/**
 * Grid column of the playhead for the part at `index`. An absolutely placed grid child with only a
 * start line stretches to the grid's end, so the span must be explicit.
 */
export function playheadGridColumn(index: number): string {
  return `${index + 2} / span 1`;
}

const percent = (value01: number) => `${Math.round(Math.max(0, Math.min(1, value01)) * 1000) / 10}%`;

/**
 * A thin line over the column that is playing, at how far into that part the song is, with a cap
 * on that part's bar ruler. Written straight to the DOM on each frame, never to React state.
 */
function Playhead({ spans }: { spans: readonly StageSpan[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLDivElement>(null);
  useFrameListener((frame) => {
    const host = ref.current;
    const mark = line.current;
    if (!host || !mark) return;
    const index = frame.playing ? spans.findIndex((span) => span.id === frame.currentStageId) : -1;
    const playingId = index < 0 ? null : spans[index].id;
    const at = percent(frame.stageProgress01);
    host.hidden = index < 0;
    host.parentElement?.querySelectorAll<HTMLElement>('.track-ruler-cap').forEach((cap) => {
      const on = cap.dataset.capStage === playingId;
      cap.hidden = !on;
      if (on) cap.style.left = at;
    });
    if (index < 0) return;
    host.style.gridColumn = playheadGridColumn(index);
    mark.style.left = at;
  });
  return (
    <div ref={ref} className="track-playhead" aria-hidden="true" title={L.playhead} hidden>
      <div ref={line} className="track-playhead-line" />
    </div>
  );
}

interface TracksScreenProps {
  /** Inside the SPLIT pane: slimmer names, parts and rows (sizes in tracks.css). */
  compact?: boolean;
}

/** The TRACKS screen: the song as a grid, sounds down the side and its parts across the top. */
export function TracksScreen({ compact = false }: TracksScreenProps) {
  const doc = usePatchStore((s) => s.doc);
  const selectedNodeId = usePatchStore((s) => s.selectedNodeId);
  const bpm = usePatchStore((s) => s.doc.meta.bpm);
  const snapshot = useTransportSnapshot();
  const scrollRef = useRef<HTMLDivElement>(null);
  useScrollFade(scrollRef);
  const topology = useStableTopology(doc);
  const { spans, totalBars } = useMemo(() => stageSpans(doc), [doc]);
  const rows = useMemo(() => listTrackRows(doc), [doc]);
  const order = useMemo(() => rows.map((row) => row.id), [rows]);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const onDragEnd = useCallback(() => { setDraggingId(null); setDropTargetId(null); }, []);
  const onMove = useCallback((sourceId: string, targetId: string) => {
    const state = usePatchStore.getState();
    const before = state.doc;
    state.moveTrack(sourceId, targetId);
    if (usePatchStore.getState().doc === before) return;
    const movedRows = listTrackRows(usePatchStore.getState().doc);
    const index = movedRows.findIndex((row) => row.id === sourceId);
    setAnnouncement(L.reordered(movedRows[index].label, index + 1, movedRows.length));
  }, []);
  const orderControls = useMemo<TrackOrderControls>(() => ({
    order, draggingId, dropTargetId, onDragStart: setDraggingId, onDragTarget: setDropTargetId, onDragEnd, onMove,
  }), [order, draggingId, dropTargetId, onDragEnd, onMove]);
  const cells = useMemo(
    () =>
      rows.map((row) => ({
        row,
        node: doc.nodes.find((node) => node.id === row.id),
        preferred: preferredTapId(doc, row),
        tapIds: spans.map((span) => cellTapIds(doc, row, span.id)),
      })),
    [doc, rows, spans],
  );
  const focusStageId = resolveFocusStageId(snapshot.playing, snapshot.currentStageId, doc.transport.activeStageId);
  const style: CSSProperties = useMemo(
    () => ({ gridTemplateColumns: gridColumns(spans), gridTemplateRows: gridRows(rows.length) }),
    [spans, rows.length],
  );

  return (
    <section className={`tracks-screen ${compact ? 'is-compact' : ''}`} aria-label={L.region}>
      <span className="track-reorder-announcement" role="status" aria-live="polite">{announcement}</span>
      <div className="tracks-toolbar">
        <span className="tracks-song" title={L.songTitle}>
          <span className="tracks-song-word">{L.songWord}</span>
          <span className="tracks-total">{L.totalBars(totalBars)}</span>
          <span className="tracks-song-dot" aria-hidden="true" />
          <span className="tracks-song-time">{L.songLength(songClock(totalBars, bpm), bpm)}</span>
        </span>
        <AddStagePanel />
      </div>
      <div className="tracks-scroll-frame">
        <div ref={scrollRef} className="tracks-scroll">
          <div className={`tracks-grid${rows.length > 0 ? ' has-rows' : ''}`} role="grid" aria-label={L.region} style={style}>
            <div className="track-row" role="row">
              <div className="track-corner" role="columnheader">
                {L.corner}
              </div>
              {spans.map((span, index) => (
                <StageHeader
                  key={span.id}
                  span={span}
                  index={index}
                  count={spans.length}
                  energy={energySegments(topology.stageEnergy[span.id])}
                  focused={span.id === focusStageId}
                  queued={span.id === snapshot.pendingStageId}
                  stageOrder={doc.stageOrder}
                />
              ))}
            </div>
            {cells.map(({ row, node, preferred, tapIds }) => (
              <TrackRowView
                key={row.id}
                row={row}
                node={node}
                spans={spans}
                tapIds={tapIds}
                preferredTapId={preferred}
                focusStageId={focusStageId}
                selected={row.id === selectedNodeId}
                orderControls={orderControls}
              />
            ))}
            <GhostRow spans={spans} />
            {rows.length > 0 ? <GridFiller spans={spans} /> : null}
            <Playhead spans={spans} />
          </div>
          {rows.length === 0 ? (
            <p className="tracks-empty">
              <span className="tracks-empty-arrow" aria-hidden="true">
                {L.emptyArrow}
              </span>
              {L.empty}
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}

export default TracksScreen;
