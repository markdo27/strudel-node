import { memo } from 'react';
import { BaseEdge, getStraightPath, type EdgeProps } from '@xyflow/react';
import type { SpineFlowEdge } from '../graph/flow-types';

/** Decorative song-order link between stage cards. Not a signal cable: no interaction. */
function SpineLinkEdgeView({ id, sourceX, sourceY, targetX, targetY }: EdgeProps<SpineFlowEdge>) {
  const [path] = getStraightPath({ sourceX, sourceY, targetX, targetY });
  return <BaseEdge id={id} path={path} className="spine-link" interactionWidth={0} />;
}

export const SpineLinkEdge = memo(SpineLinkEdgeView);
