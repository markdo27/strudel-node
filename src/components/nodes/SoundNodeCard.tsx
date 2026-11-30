import { memo, useCallback, useMemo, useRef } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import type { SoundNode } from '../../model/schema';
import { getPresetsBySoundType } from '../../presets/sound-presets';
import { usePatchStore } from '../../store/usePatchStore';
import { HANDLE_OUT, type SoundFlowNode } from '../graph/flow-types';
import { releaseFocusAfterPointerClick } from '../keyboard';
import { WIRING_LABELS as W } from '../onboarding-labels';
import { SOUND_CARD_LABELS as L } from '../ui-labels';
import { SOUND_CARD_LABELS as SL } from '../sound-labels';
import { ROLE_WORDS, roleKeyForNode, roleStyle } from '../role-colors';
import { COMPACT_KNOBS, COMPACT_KNOB_LABELS, DEEP_CONTROLS } from './knob-defs';
import { Knob, NO_DRAG, StepStrip, cardClassName, readNumber, useVoicePulse, type ParamChange } from './node-parts';
import { SoundDeepPanel } from './SoundDeepPanel';
import { mainStepCells, toggleMainStep } from './step-logic';
import { useViewStore } from '../../store/view';

export { COMPACT_KNOB_LABELS };

function optionLabel(node: SoundNode, key: string): string | null {
  const def = DEEP_CONTROLS[node.soundType].find((d) => d.key === key);
  if (!def || def.kind !== 'choice') return null;
  const value = (node.params as unknown as Record<string, unknown>)[key];
  return def.options.find((option) => option.value === value)?.label ?? null;
}

/** Pads have no step grid; the compact card shows what they are doing instead. */
function PadSummary({ node }: { node: SoundNode }) {
  const parts = [optionLabel(node, 'mode'), optionLabel(node, 'progressionId')].filter(Boolean);
  return <div className="pad-line">{parts.join(' - ') || L.sustained}</div>;
}

function PresetPicker({ node }: { node: SoundNode }) {
  const presets = useMemo(() => getPresetsBySoundType(node.soundType), [node.soundType]);
  const known = presets.some((preset) => preset.id === node.presetId);
  return (
    <select
      className={`preset-select ${NO_DRAG}`}
      aria-label={L.preset(node.label)}
      value={known ? node.presetId : ''}
      onChange={(event) => {
        const presetId = event.currentTarget.value;
        if (presetId) usePatchStore.getState().applySoundPresetToNode(node.id, presetId);
      }}
    >
      {known ? null : <option value="">{L.customSound}</option>}
      {presets.map((preset) => (
        <option key={preset.id} value={preset.id}>
          {preset.name}
        </option>
      ))}
    </select>
  );
}

function ToolButton({
  label,
  title,
  active,
  className,
  onClick,
}: {
  label: string;
  title: string;
  active?: boolean;
  className?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      className={`nbtn ${className ?? ''} ${active ? 'on' : ''} ${NO_DRAG}`}
      onClick={(event) => {
        onClick();
        releaseFocusAfterPointerClick(event);
      }}
    >
      {label}
    </button>
  );
}

/** Under a card that plays in other parts only: says which part it sits out. */
export function PartCaption({ part }: { part: string | null }) {
  return part ? <div className="part-caption">{SL.notInPart(part)}</div> : null;
}

/** Shown while a card plays in no part; a click opens TRACKS, where parts are switched on. */
export function NotPlayingBadge() {
  return (
    <button
      type="button"
      className="not-playing-badge nodrag"
      title={W.notPlayingTitle}
      onClick={(event) => {
        event.stopPropagation();
        useViewStore.getState().showTracks();
      }}
    >
      {W.notPlaying}
    </button>
  );
}

function SoundNodeCardView({ id, data }: NodeProps<SoundFlowNode>) {
  const { node, tone, unrouted, absentFrom } = data;
  const rootRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  useVoicePulse(id, rootRef, stripRef);

  const onParam = useCallback<ParamChange>(
    (key, value, recordHistory) => usePatchStore.getState().updateNodeParams(id, { [key]: value }, recordHistory),
    [id],
  );
  const onPatch = useCallback(
    (patch: Record<string, unknown>) => usePatchStore.getState().updateNodeParams(id, patch, true),
    [id],
  );
  const cells = useMemo(() => mainStepCells(node), [node]);
  const onStep = useCallback(
    (index: number) => {
      const current = usePatchStore.getState().doc.nodes.find((n) => n.id === id);
      if (!current || current.kind !== 'sound') return;
      const patch = toggleMainStep(current, index);
      if (patch) usePatchStore.getState().updateNodeParams(id, patch, true);
    },
    [id],
  );

  const store = usePatchStore.getState;
  const role = roleKeyForNode(node);
  return (
    <div
      ref={rootRef}
      style={roleStyle(role)}
      className={cardClassName('node-card sound-card', tone, {
        expanded: node.expanded,
        muted: node.muted,
        solo: node.solo,
      })}
      data-sound={node.soundType}
    >
      <div className="node-head">
        <div className="node-id">
          <span className="led" />
          <span className="node-title" title={node.label}>
            {node.label}
          </span>
          <span className="role-badge role-tinted">{ROLE_WORDS[role]}</span>
          {node.muted ? <span className="muted-tag">{SL.muted}</span> : null}
        </div>
        <div className="node-tools">
          <ToolButton label={L.mute} title={L.muteTitle} className="tool-mute" active={node.muted} onClick={() => store().toggleNodeMute(id)} />
          <ToolButton label={L.solo} title={L.soloTitle} className="tool-solo" active={node.solo} onClick={() => store().toggleNodeSolo(id)} />
        </div>
      </div>

      <div className="preset-row">
        <PresetPicker node={node} />
        <div className="node-tools">
          <ToolButton label={L.inspire} title={L.inspireTitle} className="inspire" onClick={() => store().inspireNode(id)} />
          <ToolButton label={L.deep} title={L.deepTitle} className="tool-deep" active={node.expanded} onClick={() => store().toggleNodeExpanded(id)} />
        </div>
      </div>

      <div className="knobs">
        {COMPACT_KNOBS[node.soundType].map((def) => (
          <Knob
            key={def.key}
            def={def}
            value={readNumber(node.params, def.key, def.min)}
            onChange={(value, recordHistory) => onParam(def.key, value, recordHistory)}
          />
        ))}
      </div>

      {cells ? (
        <StepStrip cells={cells} label={L.pattern(node.label)} onToggle={onStep} stripRef={stripRef} />
      ) : (
        <PadSummary node={node} />
      )}

      <PartCaption part={absentFrom} />

      {node.expanded ? <SoundDeepPanel node={node} onParam={onParam} onPatch={onPatch} /> : null}

      {unrouted ? <NotPlayingBadge /> : null}
      <Handle type="source" position={Position.Right} id={HANDLE_OUT} className="port out" title={W.soundOutTitle} />
    </div>
  );
}

export const SoundNodeCard = memo(SoundNodeCardView);

export default SoundNodeCard;
