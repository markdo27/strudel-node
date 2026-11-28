import { useMemo, useRef } from 'react';
import type { StudioFlowEdge, StudioFlowNode } from './flow-types';
import { buildFlowEdges, buildFlowNodes, reuseUnchanged, type FlowGraphInput } from './flow-graph';

function indexById<T extends { id: string }>(items: readonly T[]): ReadonlyMap<string, T> {
  return new Map(items.map((item) => [item.id, item]));
}

/**
 * Turns the patch document into React Flow nodes and edges. Unchanged items keep their
 * identity between renders so only the cards that actually changed re-render.
 */
export function useFlowGraph(input: FlowGraphInput): { nodes: StudioFlowNode[]; edges: StudioFlowEdge[] } {
  const nodeCache = useRef<ReadonlyMap<string, StudioFlowNode>>(new Map());
  const edgeCache = useRef<ReadonlyMap<string, StudioFlowEdge>>(new Map());
  const { doc, topology, focusStageId, hoveredNodeId, selectedNodeId, selectedNodeIds, selectedEdgeId, spliceEdgeId, queuedStageId, measured } =
    input;

  const nodes = useMemo(() => {
    const next = reuseUnchanged(
      nodeCache.current,
      buildFlowNodes({ doc, topology, focusStageId, hoveredNodeId, selectedNodeId, selectedNodeIds, selectedEdgeId, spliceEdgeId, queuedStageId, measured }),
    );
    nodeCache.current = indexById(next);
    return next;
  }, [doc, topology, focusStageId, hoveredNodeId, selectedNodeId, selectedNodeIds, selectedEdgeId, spliceEdgeId, queuedStageId, measured]);

  const edges = useMemo(() => {
    const next = reuseUnchanged(
      edgeCache.current,
      buildFlowEdges({ doc, topology, focusStageId, hoveredNodeId, selectedNodeId, selectedNodeIds, selectedEdgeId, spliceEdgeId, queuedStageId, measured }),
    );
    edgeCache.current = indexById(next);
    return next;
  }, [doc, topology, focusStageId, hoveredNodeId, selectedNodeId, selectedNodeIds, selectedEdgeId, spliceEdgeId, queuedStageId, measured]);

  return { nodes, edges };
}
