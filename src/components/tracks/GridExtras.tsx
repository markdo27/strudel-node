import type { CSSProperties } from 'react';
import type { StageSpan } from '../../model/arrangement';
import { useDrawerUi } from '../drawer/drawer-ui';
import { TRACKS_LABELS as L } from './tracks-labels';

const barsStyle = (span: StageSpan) => ({ '--bars': span.bars }) as CSSProperties;

/** The last row: a quiet "+ Add sound" that opens the sound list, over empty phrase lines. */
export function GhostRow({ spans }: { spans: readonly StageSpan[] }) {
  return (
    <div className="track-ghost-row" role="row">
      <div className="track-ghost-head" role="rowheader">
        <button
          type="button"
          className="track-ghost-add"
          title={L.addSoundTitle}
          onClick={() => useDrawerUi.getState().focusSearch()}
        >
          {L.addSound}
        </button>
      </div>
      {spans.map((span) => (
        <div key={span.id} className="track-ghost-cell" aria-hidden="true" style={barsStyle(span)} />
      ))}
    </div>
  );
}

/** Runs the name column and the part columns on to the bottom of the screen. */
export function GridFiller({ spans }: { spans: readonly StageSpan[] }) {
  return (
    <>
      <div className="tracks-filler-head" aria-hidden="true" />
      {spans.map((span, index) => (
        <div
          key={span.id}
          className="tracks-filler"
          aria-hidden="true"
          style={{ ...barsStyle(span), gridColumn: `${index + 2} / span 1` }}
        />
      ))}
    </>
  );
}
