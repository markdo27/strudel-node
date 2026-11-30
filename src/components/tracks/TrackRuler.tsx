import type { CSSProperties } from 'react';
import { rulerMarks } from './tracks-grid';
import { TRACKS_LABELS as L } from './tracks-labels';

interface TrackRulerProps {
  stageId: string;
  startBar: number;
  bars: number;
}

/**
 * Bar numbers under a part header, one tick per bar. The playhead cap inside it is moved by the
 * Playhead's frame listener, so the ruler never re-renders while the song plays.
 */
export function TrackRuler({ stageId, startBar, bars }: TrackRulerProps) {
  const marks = rulerMarks(startBar, bars);
  return (
    <div
      className="track-ruler"
      aria-hidden="true"
      title={L.rulerTitle(startBar + 1, startBar + bars)}
      style={{ '--bars': bars } as CSSProperties}
    >
      {marks.map((mark) => (
        <span
          key={mark.bar}
          className={`track-ruler-num${mark.first ? ' is-first' : ''}`}
          style={{ left: `${mark.at * 100}%` }}
        >
          {mark.bar}
        </span>
      ))}
      <span className="track-ruler-cap" data-cap-stage={stageId} title={L.playheadCap} hidden />
    </div>
  );
}
