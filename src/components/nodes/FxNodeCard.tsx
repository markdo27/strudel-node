import { memo, useCallback, useRef } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { usePatchStore } from '../../store/usePatchStore';
import { HANDLE_IN, HANDLE_OUT, type FxFlowNode } from '../graph/flow-types';
import { releaseFocusAfterPointerClick } from '../keyboard';
import { WIRING_LABELS as W } from '../onboarding-labels';
import { FX_CARD_LABELS as L } from '../ui-labels';
import { FX_CONTROLS } from './knob-defs';
import { NotPlayingBadge, PartCaption } from './SoundNodeCard';
import { ChoiceChip, Knob, NO_DRAG, cardClassName, readNumber, useVoicePulse } from './node-parts';

function FxNodeCardView({ id, data }: NodeProps<FxFlowNode>) {
  const { node, tone, shared, unrouted, absentFrom } = data;
  const rootRef = useRef<HTMLDivElement>(null);
  useVoicePulse(id, rootRef);
  const def = FX_CONTROLS[node.fxType];

  const onPatch = useCallback(
    (patch: Record<string, unknown>) => usePatchStore.getState().updateNodeParams(id, patch, true),
    [id],
  );
  const params = node.params as unknown as Record<string, unknown>;

  return (
    <div ref={rootRef} className={cardClassName('node-card fx-card', tone, { bypassed: node.bypassed })} data-fx={node.fxType}>
      <Handle type="target" position={Position.Left} id={HANDLE_IN} className="port in" title={W.fxInTitle} />
      <div className="node-head">
        <div className="node-id">
          <span className="led" />
          <span className="node-title" title={node.label}>
            {node.label}
          </span>
        </div>
        <div className="node-tools">
          {shared ? (
            <span className="role-badge shared" title={L.sharedTitle}>
              {L.shared}
            </span>
          ) : null}
          <span className="role-badge">{def.badge}</span>
          <button
            type="button"
            className={`nbtn fx-off ${node.bypassed ? 'on' : ''} ${NO_DRAG}`}
            title={node.bypassed ? L.offActiveTitle : L.offTitle}
            aria-pressed={node.bypassed}
            onClick={(event) => {
              usePatchStore.getState().toggleFxBypass(id);
              releaseFocusAfterPointerClick(event);
            }}
          >
            {L.off}
          </button>
        </div>
      </div>

      {def.choice ? <ChoiceChip def={def.choice} value={params[def.choice.key]} onChange={onPatch} /> : null}

      <div className="knobs" style={{ gridTemplateColumns: `repeat(${def.knobs.length}, 1fr)` }}>
        {def.knobs.map((knob) => (
          <Knob
            key={knob.key}
            def={knob}
            value={readNumber(node.params, knob.key, knob.min)}
            onChange={(value, recordHistory) =>
              usePatchStore.getState().updateNodeParams(id, { [knob.key]: value }, recordHistory)
            }
          />
        ))}
      </div>

      <PartCaption part={absentFrom} />
      {unrouted ? <NotPlayingBadge /> : null}
      <Handle type="source" position={Position.Right} id={HANDLE_OUT} className="port out" title={W.fxOutTitle} />
    </div>
  );
}

export const FxNodeCard = memo(FxNodeCardView);

export default FxNodeCard;
