import { memo } from 'react';
import { BaseEdge, getBezierPath, type EdgeProps } from '@xyflow/react';
import type { CableFlowEdge } from '../graph/flow-types';

export const CABLE_ACCENT = '#FFD21F';
const CABLE_IDLE = '#3D3D46';
const CABLE_SELECTED = '#F4F4F1';

/** Anti-spaghetti: cables that do not feed the stage in focus fade back to this. */
export const CABLE_DIM_OPACITY = 0.18;
const CABLE_ACTIVE_OPACITY = 0.92;
const CABLE_HOVER_OPACITY = 0.9;
const CABLE_HIT_WIDTH = 18;

export interface CableVisualInput {
  belongsToActiveStage: boolean;
  hovered: boolean;
  spliceTarget?: boolean;
  selected?: boolean;
}

export interface CableVisualState {
  opacity: number;
  stroke: string;
  strokeWidth: number;
  /** Whether the yellow cable carries the moving pulse overlay while the set is playing. */
  pulse: boolean;
}

export function getCableVisualState(input: CableVisualInput): CableVisualState {
  if (input.spliceTarget) {
    return { opacity: 1, stroke: CABLE_ACCENT, strokeWidth: 3.2, pulse: false };
  }
  const base: CableVisualState = input.belongsToActiveStage
    ? { opacity: CABLE_ACTIVE_OPACITY, stroke: CABLE_ACCENT, strokeWidth: 2.2, pulse: true }
    : input.hovered
      ? { opacity: CABLE_HOVER_OPACITY, stroke: CABLE_ACCENT, strokeWidth: 2, pulse: false }
      : { opacity: CABLE_DIM_OPACITY, stroke: CABLE_IDLE, strokeWidth: 1.15, pulse: false };
  if (!input.selected) return base;
  return {
    ...base,
    opacity: Math.max(base.opacity, 0.95),
    stroke: CABLE_SELECTED,
    strokeWidth: base.strokeWidth + 0.6,
  };
}

/**
 * A display-only cable into MASTER OUT: faint and dashed, brighter when its sound plays in
 * the part in focus. While the set plays the dashes flow toward master.
 */
function MasterCable({ id, path, active, spliceTarget }: { id: string; path: string; active: boolean; spliceTarget: boolean }) {
  const className = ['master-cable', active ? 'active' : '', spliceTarget ? 'splice-target' : ''].filter(Boolean).join(' ');
  return <BaseEdge id={id} path={path} className={className} interactionWidth={0} />;
}

function SignalCableEdgeView({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  selected,
}: EdgeProps<CableFlowEdge>) {
  const [path] = getBezierPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition });
  if (data?.virtual) {
    return <MasterCable id={id} path={path} active={data.active} spliceTarget={data.spliceTarget} />;
  }
  const visual = getCableVisualState({
    belongsToActiveStage: data?.active ?? false,
    hovered: data?.hovered ?? false,
    spliceTarget: data?.spliceTarget ?? false,
    selected: selected ?? false,
  });
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        className="signal-cable"
        interactionWidth={CABLE_HIT_WIDTH}
        style={{ stroke: visual.stroke, strokeWidth: visual.strokeWidth, opacity: visual.opacity }}
      />
      {visual.pulse ? <path d={path} className="cable-pulse" fill="none" /> : null}
    </>
  );
}

export const SignalCableEdge = memo(SignalCableEdgeView);

export default SignalCableEdge;
