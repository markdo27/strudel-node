import { memo, type CSSProperties } from 'react';
import { BaseEdge, getBezierPath, type EdgeProps } from '@xyflow/react';
import type { CableFlowEdge } from '../graph/flow-types';

/** Cable strokes are theme tokens, so the canvas follows theme.css. */
export const CABLE_ACCENT = 'var(--accent)';
export const CABLE_IDLE = 'var(--line-strong)';
export const CABLE_ACTIVE = 'var(--t3)';
export const CABLE_HOVER = 'var(--t2)';
export const CABLE_SELECTED = CABLE_ACCENT;
const CABLE_HIT_WIDTH = 18;
const CABLE_WIDTH = 1.5;
const CABLE_SELECTED_WIDTH = 2;
const CABLE_SPLICE_WIDTH = 2.5;

export interface CableVisualInput {
  belongsToActiveStage: boolean;
  hovered: boolean;
  spliceTarget?: boolean;
  selected?: boolean;
}

export interface CableVisualState {
  /** Cables never fade by opacity; inactive ones use a quieter line colour instead. */
  opacity: number;
  stroke: string;
  strokeWidth: number;
  /** Whether the cable carries the moving pulse overlay while the set is playing. */
  pulse: boolean;
}

/**
 * Calm cables: grey lines, a lighter grey for the part being heard (with a moving pulse while
 * playing), and the accent only for the one cable you picked or are splicing into.
 */
export function getCableVisualState(input: CableVisualInput): CableVisualState {
  if (input.spliceTarget) {
    return { opacity: 1, stroke: CABLE_ACCENT, strokeWidth: CABLE_SPLICE_WIDTH, pulse: false };
  }
  const pulse = input.belongsToActiveStage;
  if (input.selected) return { opacity: 1, stroke: CABLE_SELECTED, strokeWidth: CABLE_SELECTED_WIDTH, pulse };
  if (input.belongsToActiveStage) return { opacity: 1, stroke: CABLE_ACTIVE, strokeWidth: CABLE_WIDTH, pulse };
  if (input.hovered) return { opacity: 1, stroke: CABLE_HOVER, strokeWidth: CABLE_WIDTH, pulse: false };
  return { opacity: 1, stroke: CABLE_IDLE, strokeWidth: CABLE_WIDTH, pulse: false };
}

/**
 * A display-only cable into master: faint and dashed, brighter when its sound plays in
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
        className={data?.active && !selected ? 'signal-cable is-active' : 'signal-cable'}
        interactionWidth={CABLE_HIT_WIDTH}
        style={{ '--cable-stroke': visual.stroke, strokeWidth: visual.strokeWidth, opacity: visual.opacity } as CSSProperties}
      />
      {visual.pulse ? <path d={path} className="cable-pulse" fill="none" /> : null}
    </>
  );
}

export const SignalCableEdge = memo(SignalCableEdgeView);

export default SignalCableEdge;
