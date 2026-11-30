import { memo, useRef } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { usePatchStore } from '../../store/usePatchStore';
import { HANDLE_IN, type MasterFlowNode } from '../graph/flow-types';
import { releaseFocusAfterPointerClick } from '../keyboard';
import { MASTER_LABELS as L } from '../ui-labels';
import { SOUND_MASTER_LABELS as ML } from '../sound-labels';
import { useFrameListener } from '../visual-bus';
import type { KnobDef } from './knob-defs';
import { Knob, NO_DRAG } from './node-parts';

const METER_BAR_COUNT = 12;
const IDLE_BAR_HEIGHT = 6;
const MAX_MASTER_VOLUME = 1.5;
/** Peak level above which the meter warns that the mix is too loud. */
const HOT_PEAK = 0.98;

const VOLUME_KNOB: KnobDef = {
  kind: 'knob',
  key: 'gain',
  label: L.volume,
  min: 0,
  max: MAX_MASTER_VOLUME,
  step: 0.01,
  format: (value) => String(Math.round(value * 100)),
};

const BAR_INDEXES = Array.from({ length: METER_BAR_COUNT }, (_, i) => i);

/** Peak of each slice of the scope buffer, as a bar height in percent. */
export function waveformBarHeights(waveform: ArrayLike<number> | null | undefined, bars: number): number[] {
  if (!waveform || waveform.length === 0 || bars <= 0) return Array.from({ length: Math.max(0, bars) }, () => IDLE_BAR_HEIGHT);
  const slice = Math.max(1, Math.floor(waveform.length / bars));
  return Array.from({ length: bars }, (_, bar) => {
    let peak = 0;
    const end = Math.min(waveform.length, (bar + 1) * slice);
    for (let i = bar * slice; i < end; i++) peak = Math.max(peak, Math.abs(waveform[i]));
    return Math.max(IDLE_BAR_HEIGHT, Math.min(100, Math.round(peak * 100)));
  });
}

function MasterNodeCardView({ data }: NodeProps<MasterFlowNode>) {
  const { node, autoSidechain } = data;
  const barsRef = useRef<HTMLDivElement>(null);
  const peakRef = useRef<HTMLSpanElement>(null);

  useFrameListener((frame) => {
    const bars = barsRef.current;
    if (!bars) return;
    const heights = frame.playing
      ? waveformBarHeights(frame.masterLevels.waveform, METER_BAR_COUNT)
      : waveformBarHeights(null, METER_BAR_COUNT);
    heights.forEach((height, i) => {
      const bar = bars.children[i] as HTMLElement | undefined;
      if (bar) bar.style.height = `${height}%`;
    });
    const peak = peakRef.current;
    if (peak) {
      const level = frame.playing ? Math.max(frame.masterLevels.peakL, frame.masterLevels.peakR) : 0;
      const state = level > HOT_PEAK ? 'hot' : frame.playing ? 'live' : 'idle';
      if (peak.dataset.state !== state) {
        peak.dataset.state = state;
        peak.textContent = ML[state];
      }
    }
  });

  return (
    <div className="master-card">
      {/* Only the display cables into master land here; nothing can be wired to it by hand. */}
      <Handle type="target" position={Position.Left} id={HANDLE_IN} className="port in master-in" isConnectable={false} />
      <div className="master-head">
        <span className="master-title">{ML.title}</span>
        <span className="master-state" ref={peakRef} data-state="idle">
          {ML.idle}
        </span>
      </div>
      <div className="meter-bars" ref={barsRef} aria-hidden="true">
        {BAR_INDEXES.map((i) => (
          <div key={i} className="mbar" style={{ height: `${IDLE_BAR_HEIGHT}%` }} />
        ))}
      </div>
      <div className="master-volume">
        <Knob
          def={VOLUME_KNOB}
          value={node.gain}
          onChange={(value, recordHistory) =>
            usePatchStore.getState().updateNodeParams(node.id, { gain: value }, recordHistory)
          }
        />
      </div>
      <div className="master-foot">
        <button
          type="button"
          className={`master-toggle ${autoSidechain ? 'on' : ''} ${NO_DRAG}`}
          aria-pressed={autoSidechain}
          title={L.sidechainTitle}
          onClick={(event) => {
            usePatchStore.getState().updateMeta({ autoSidechain: !autoSidechain });
            releaseFocusAfterPointerClick(event);
          }}
        >
          {ML.sidechain(autoSidechain)}
        </button>
        <span className="master-chain" title={L.chainTitle}>
          {L.chain}
        </span>
      </div>
    </div>
  );
}

export const MasterNodeCard = memo(MasterNodeCardView);

export default MasterNodeCard;
