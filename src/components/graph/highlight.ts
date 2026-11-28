import type { PatchDocument, StudioEdge, StudioNode } from '../../model/schema';
import type { TopologyAnalysis } from '../../model/topology';

export interface GraphBranch {
  nodeIds: ReadonlySet<string>;
  edgeIds: ReadonlySet<string>;
}

export interface SpineLink {
  id: string;
  source: string;
  target: string;
}

const EMPTY_BRANCH: GraphBranch = { nodeIds: new Set<string>(), edgeIds: new Set<string>() };

/** While playing, the stage the engine is actually on wins; otherwise the stage the user picked. */
export function resolveFocusStageId(
  playing: boolean,
  currentStageId: string | null,
  activeStageId: string,
): string {
  return playing && currentStageId ? currentStageId : activeStageId;
}

function indexEdges(edges: readonly StudioEdge[]): {
  incoming: Map<string, StudioEdge[]>;
  outgoing: Map<string, StudioEdge[]>;
} {
  const incoming = new Map<string, StudioEdge[]>();
  const outgoing = new Map<string, StudioEdge[]>();
  for (const edge of edges) {
    incoming.set(edge.target, [...(incoming.get(edge.target) ?? []), edge]);
    outgoing.set(edge.source, [...(outgoing.get(edge.source) ?? []), edge]);
  }
  return { incoming, outgoing };
}

function walk(
  startId: string,
  lookup: Map<string, StudioEdge[]>,
  pick: (edge: StudioEdge) => string,
  nodeById: Map<string, StudioNode>,
  nodeIds: Set<string>,
  edgeIds: Set<string>,
): void {
  const queue = [startId];
  const seen = new Set<string>([startId]);
  while (queue.length > 0) {
    const current = queue.shift() as string;
    for (const edge of lookup.get(current) ?? []) {
      const nextId = pick(edge);
      edgeIds.add(edge.id);
      nodeIds.add(nextId);
      // Only FX cards pass signal through; sounds start a chain and stages end it.
      if (!seen.has(nextId) && nodeById.get(nextId)?.kind === 'fx') {
        seen.add(nextId);
        queue.push(nextId);
      }
    }
  }
}

/**
 * The cards and cables a hovered card belongs to. A stage reveals everything feeding it;
 * a sound or FX card reveals its own chain upstream and downstream.
 */
export function collectBranch(
  doc: PatchDocument,
  topology: TopologyAnalysis,
  nodeId: string,
): GraphBranch {
  const nodeById = new Map<string, StudioNode>(doc.nodes.map((n) => [n.id, n]));
  const node = nodeById.get(nodeId);
  if (!node) return EMPTY_BRANCH;
  if (node.kind === 'stage') {
    return {
      nodeIds: topology.activeNodeIdsForStage(nodeId),
      edgeIds: topology.activeEdgeIdsForStage(nodeId),
    };
  }
  if (node.kind === 'master') {
    return { nodeIds: new Set<string>([nodeId]), edgeIds: new Set<string>() };
  }

  const { incoming, outgoing } = indexEdges(doc.edges);
  const nodeIds = new Set<string>([nodeId]);
  const edgeIds = new Set<string>();
  walk(nodeId, outgoing, (edge) => edge.target, nodeById, nodeIds, edgeIds);
  walk(nodeId, incoming, (edge) => edge.source, nodeById, nodeIds, edgeIds);
  return { nodeIds, edgeIds };
}

/** Decorative spine: stage to stage in song order, then the last stage to the Master card. */
export function buildSpineLinks(doc: PatchDocument): SpineLink[] {
  const stageIds = new Set(doc.nodes.filter((n) => n.kind === 'stage').map((n) => n.id));
  const ordered = doc.stageOrder.filter((id) => stageIds.has(id));
  const master = doc.nodes.find((n) => n.kind === 'master');
  const chain = master ? [...ordered, master.id] : ordered;
  return chain.slice(1).map((target, index) => {
    const source = chain[index];
    return { id: `spine:${source}->${target}`, source, target };
  });
}

/** Card fields that only change how the canvas looks, never how the set sounds. */
const LAYOUT_ONLY_NODE_KEYS = new Set(['position', 'expanded']);

function sameExceptLayout(a: StudioNode, b: StudioNode): boolean {
  if (a === b) return true;
  const aRecord = a as unknown as Record<string, unknown>;
  const bRecord = b as unknown as Record<string, unknown>;
  const keys = new Set([...Object.keys(aRecord), ...Object.keys(bRecord)]);
  for (const key of keys) {
    if (LAYOUT_ONLY_NODE_KEYS.has(key)) continue;
    if (aRecord[key] !== bRecord[key]) return false;
  }
  return true;
}

/**
 * True when the only difference between two documents is canvas layout (card positions,
 * Deep panels open or closed). The audio engine ignores those, so they skip a resync.
 */
export function isLayoutOnlyChange(prev: PatchDocument, next: PatchDocument): boolean {
  if (prev === next) return false;
  if (
    prev.meta !== next.meta ||
    prev.transport !== next.transport ||
    prev.stageOrder !== next.stageOrder ||
    prev.edges !== next.edges ||
    prev.schemaVersion !== next.schemaVersion ||
    prev.nodes.length !== next.nodes.length
  ) {
    return false;
  }
  return prev.nodes.every((node, index) => {
    const other = next.nodes[index];
    return node.id === other.id && sameExceptLayout(node, other);
  });
}
