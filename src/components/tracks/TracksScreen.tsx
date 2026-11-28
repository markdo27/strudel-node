import { useMemo, useRef, type CSSProperties } from 'react';
import { cellTapIds, listTrackRows, preferredTapId, stageSpans, type StageSpan, type TrackRow } from '../../model/arrangement';
import { usePatchStore } from '../../store/usePatchStore';
import { useViewStore } from '../../store/view';
import { SmartGuidePill } from '../SmartGuidePill';
import { AddStagePanel } from '../AddStagePanel';
import { useStableTopology } from '../graph/canvas-hooks';
import { resolveFocusStageId } from '../graph/highlight';
import { energySegments } from '../nodes/stage-logic';
import { useFrameListener, useTransportSnapshot } from '../visual-bus';
import { StageHeader } from './StageHeader';
import { TrackCell } from './TrackCell';
import { TRACKS_LABELS as L } from './tracks-labels';

/** Grid column of the row names; stage columns follow it. */
const NAME_COLUMN = 'minmax(150px, 200px)';
/** A short part still has room for its launch button and controls. */
const MIN_STAGE_WIDTH_PX = 104;

function gridColumns(spans: readonly StageSpan[]): string {
  return [NAME_COLUMN, ...spans.map((span) => `minmax(${MIN_STAGE_WIDTH_PX}px, ${span.bars}fr)`)].join(' ');
}

/**
 * Grid column of the playhead for the part at `index`. An absolutely placed grid child with only a
 * start line stretches to the grid's end, so the span must be explicit.
 */
export function playheadGridColumn(index: number): string {
  return `${index + 2} / span 1`;
}

/** A thin line over the column that is playing, at how far into that part the song is. */
function Playhead({ spans }: { spans: readonly StageSpan[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLDivElement>(null);
  useFrameListener((frame) => {
    const host = ref.current;
    const mark = line.current;
    if (!host || !mark) return;
    const index = frame.playing ? spans.findIndex((span) => span.id === frame.currentStageId) : -1;
    host.hidden = index < 0;
    if (index < 0) return;
    host.style.gridColumn = playheadGridColumn(index);
    mark.style.left = `${Math.round(Math.max(0, Math.min(1, frame.stageProgress01)) * 1000) / 10}%`;
  });
  return (
    <div ref={ref} className="track-playhead" aria-hidden="true" title={L.playhead} hidden>
      <div ref={line} className="track-playhead-line" />
    </div>
  );
}

function RowHeader({ row }: { row: TrackRow }) {
  const store = usePatchStore.getState;
  return (
    <div className={`track-row-head role-${row.role}`} role="rowheader">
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
      )}
    </div>
  );
}

/** The TRACKS screen: the song as a grid, sounds down the side and its parts across the top. */
export function TracksScreen() {
  const doc = usePatchStore((s) => s.doc);
  const snapshot = useTransportSnapshot();
  const topology = useStableTopology(doc);
  const { spans, totalBars } = useMemo(() => stageSpans(doc), [doc]);
  const rows = useMemo(() => listTrackRows(doc), [doc]);
  const cells = useMemo(
    () =>
      rows.map((row) => ({
        row,
        preferred: preferredTapId(doc, row),
        tapIds: spans.map((span) => cellTapIds(doc, row, span.id)),
      })),
    [doc, rows, spans],
  );
  const focusStageId = resolveFocusStageId(snapshot.playing, snapshot.currentStageId, doc.transport.activeStageId);
  const style: CSSProperties = useMemo(() => ({ gridTemplateColumns: gridColumns(spans) }), [spans]);

  return (
    <section className="tracks-screen" aria-label={L.region}>
      <div className="tracks-toolbar">
        <span className="tracks-total">{L.totalBars(totalBars)}</span>
        <div className="toolbar-guide">
          <SmartGuidePill fallback={<span className="tracks-hint">{L.hint}</span>} />
        </div>
        <AddStagePanel />
      </div>
      <div className="tracks-scroll">
        <div className="tracks-grid" role="grid" aria-label={L.region} style={style}>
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
          {cells.map(({ row, preferred, tapIds }) => (
            <div className="track-row" role="row" key={row.id}>
              <RowHeader row={row} />
              {spans.map((span, index) => (
                <TrackCell
                  key={span.id}
                  row={row}
                  stageId={span.id}
                  stageLabel={span.label}
                  tapIds={tapIds[index]}
                  preferredTapId={preferred}
                  focused={span.id === focusStageId}
                />
              ))}
            </div>
          ))}
          <Playhead spans={spans} />
        </div>
        {rows.length === 0 ? <p className="tracks-empty">{L.empty}</p> : null}
      </div>
    </section>
  );
}

export default TracksScreen;
