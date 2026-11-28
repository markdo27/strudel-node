import { memo, useRef } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import type { StageBars } from '../../model/schema';
import { liveEngine } from '../../audio/live-engine';
import { usePatchStore } from '../../store/usePatchStore';
import { HANDLE_IN, HANDLE_SPINE_IN, HANDLE_SPINE_OUT, type StageFlowNode } from '../graph/flow-types';
import { WIRING_LABELS as W } from '../onboarding-labels';
import { STAGE_LABELS as L } from '../ui-labels';
import { releaseFocusAfterPointerClick } from '../keyboard';
import { useFrameListener } from '../visual-bus';
import { NO_DRAG } from './node-parts';
import { ENERGY_SEGMENTS, stageNumberLabel } from './stage-logic';

export const STAGE_BAR_OPTIONS: readonly StageBars[] = [4, 8, 16, 32];

const SEGMENTS = Array.from({ length: ENERGY_SEGMENTS }, (_, i) => i);

function StageNodeCardView({ id, data }: NodeProps<StageFlowNode>) {
  const { node, order, focused, hovered, queued, energy, presentRoles, missingRoles } = data;
  const fillRef = useRef<HTMLDivElement>(null);
  const lastWidth = useRef(-1);

  useFrameListener((frame) => {
    const fill = fillRef.current;
    if (!fill) return;
    const progress = frame.playing && frame.currentStageId === id ? frame.stageProgress01 : 0;
    const width = Math.round(Math.max(0, Math.min(1, progress)) * 1000) / 10;
    if (width === lastWidth.current) return;
    lastWidth.current = width;
    fill.style.width = `${width}%`;
  });

  const className = ['stage-card', focused ? 'active' : '', hovered ? 'hovered' : '', queued ? 'queued' : '']
    .filter(Boolean)
    .join(' ');

  return (
    <div className={className} title={L.cardTitle}>
      <Handle type="target" position={Position.Left} id={HANDLE_IN} className="port in" title={W.stageInTitle} />
      <Handle type="target" position={Position.Top} id={HANDLE_SPINE_IN} className="spine-port" isConnectable={false} />

      <div className="stage-head">
        <button
          type="button"
          className={`stage-name stage-launch ${NO_DRAG}`}
          aria-label={`Launch ${node.label}`}
          onClick={(event) => {
            usePatchStore.getState().setActiveStage(id);
            if (liveEngine.isPlaying()) liveEngine.queueStage(id);
            releaseFocusAfterPointerClick(event);
          }}
        >
          {stageNumberLabel(order)} {node.label}
        </button>
        <span className="stage-meta">
          {queued ? <span className="queued-tag">{L.next}</span> : null}
          <select
            className={`stage-bars-select ${NO_DRAG}`}
            aria-label={L.barsSelect(node.label)}
            value={node.bars}
            onChange={(event) => {
              usePatchStore.getState().updateStageBars(id, Number(event.currentTarget.value) as StageBars);
            }}
          >
            {STAGE_BAR_OPTIONS.map((bars) => (
              <option key={bars} value={bars}>
                {L.bars(bars)}
              </option>
            ))}
          </select>
        </span>
      </div>

      <div className="energy" aria-label={L.energy(energy, ENERGY_SEGMENTS)}>
        {SEGMENTS.map((i) => (
          <div key={i} className={`eseg ${i < energy ? 'on' : ''}`} />
        ))}
      </div>

      <div className="roles">
        {presentRoles.map((role) => (
          <span key={role} className="rpill ok">
            {role}
          </span>
        ))}
        {missingRoles.map((role) => (
          <span key={`tip-${role}`} className="rpill tip">
            {L.missingRole(role)}
          </span>
        ))}
        {presentRoles.length === 0 && missingRoles.length === 0 ? <span className="rpill">{L.empty}</span> : null}
      </div>

      <div className="stage-progress">
        <div className="stage-progress-fill" ref={fillRef} />
      </div>

      <Handle type="source" position={Position.Bottom} id={HANDLE_SPINE_OUT} className="spine-port" isConnectable={false} />
    </div>
  );
}

export const StageNodeCard = memo(StageNodeCardView);

export default StageNodeCard;
