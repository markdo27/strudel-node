import { useRef, type ChangeEvent, type CSSProperties } from 'react';
import { useFrameListener } from '../visual-bus';
import {
  LEVEL_DEFAULT_DB,
  LEVEL_MAX_DB,
  LEVEL_MIN_DB,
  LEVEL_STEP_DB,
  formatLevelDb,
  levelToFraction,
  meterFraction,
  readMeterPeak,
  writeLevelDb,
} from './track-level';
import { LEVEL_LABELS as L } from './tracks-labels';

interface LevelFaderProps {
  nodeId: string;
  name: string;
  db: number;
}

/** A thin peak bar. It only moves when the audio side reports a level for this sound. */
function PeakMeter({ nodeId }: { nodeId: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useFrameListener((frame) => {
    const bar = ref.current;
    if (!bar) return;
    const peak = frame.playing ? (readMeterPeak(frame, nodeId) ?? 0) : 0;
    bar.style.setProperty('--meter', meterFraction(peak).toFixed(3));
    const meter = bar.parentElement;
    if (meter) {
      meter.classList.toggle('is-clipping', peak > 1);
      meter.title = L.meter(peak > 0 ? (20 * Math.log10(peak)).toFixed(1) : '-∞') + (peak > 1 ? L.clipping : '');
    }
  });
  return (
    <span className="level-meter" aria-hidden="true" title={L.meter('-∞')}>
      <span ref={ref} className="level-meter-bar" />
    </span>
  );
}

/**
 * The track's volume. One drag or one key press is one undo step; double-click goes back to the
 * default level. The dB readout shows beside the fader, in the tooltip and to screen readers.
 */
export function LevelFader({ nodeId, name, db }: LevelFaderProps) {
  const armed = useRef(true);
  const rearm = () => {
    armed.current = true;
  };
  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    writeLevelDb(nodeId, Number(event.currentTarget.value), armed.current);
    armed.current = false;
  };
  const readout = formatLevelDb(db);
  return (
    <span className="level-fader" title={`${L.title(name)}: ${readout}. ${L.resetHint}`}>
      <input
        type="range"
        className="level-input"
        min={LEVEL_MIN_DB}
        max={LEVEL_MAX_DB}
        step={LEVEL_STEP_DB}
        value={db}
        aria-label={L.title(name)}
        aria-valuetext={readout}
        style={{ '--level': levelToFraction(db).toFixed(3) } as CSSProperties}
        onChange={onChange}
        onPointerDown={rearm}
        onPointerUp={(event) => {
          rearm();
          event.currentTarget.blur();
        }}
        onKeyUp={rearm}
        onBlur={rearm}
        onDoubleClick={() => {
          rearm();
          if (db !== LEVEL_DEFAULT_DB) writeLevelDb(nodeId, LEVEL_DEFAULT_DB, true);
        }}
      />
      <PeakMeter nodeId={nodeId} />
      <span className="level-readout" aria-hidden="true">
        {readout.replace(/ dB$/, '')}
      </span>
    </span>
  );
}
