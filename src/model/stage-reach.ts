import type { PatchDocument, StudioEdge } from './schema';

/**
 * Which stages a card plays in: stages it feeds directly or through a chain of FX cards.
 * The SOUND screen hides the stages, so edits there use this to keep the song as it was.
 */
export function stagesReachedFrom(doc: PatchDocument, startId: string): Set<string> {
  const kinds = new Map(doc.nodes.map((node) => [node.id, node.kind]));
  const outgoing = new Map<string, StudioEdge[]>();
  for (const edge of doc.edges) outgoing.set(edge.source, [...(outgoing.get(edge.source) ?? []), edge]);

  const stages = new Set<string>();
  const seen = new Set<string>([startId]);
  const queue = [startId];
  while (queue.length > 0) {
    const current = queue.shift() as string;
    for (const edge of outgoing.get(current) ?? []) {
      const kind = kinds.get(edge.target);
      if (kind === 'stage') stages.add(edge.target);
      if (kind !== 'fx' || seen.has(edge.target)) continue;
      seen.add(edge.target);
      queue.push(edge.target);
    }
  }
  return stages;
}

function isPlayable(kind: string | undefined): boolean {
  return kind === 'sound' || kind === 'fx';
}

/**
 * After cards or cables were removed on the SOUND screen, give back the parts of the song a
 * sound or FX card lost because its way to a stage went through what was removed. The stage
 * edge goes on the card nearest the removed piece, so a chain keeps its surviving FX.
 * Stages that were themselves removed are not brought back.
 */
export function keepStagesAfterRemoval(
  before: PatchDocument,
  after: PatchDocument,
  makeEdgeId: (edges: readonly StudioEdge[]) => string,
): PatchDocument {
  const kinds = new Map(after.nodes.map((node) => [node.id, node.kind]));
  const stillStage = (id: string) => kinds.get(id) === 'stage';
  const lost = new Map<string, Set<string>>();
  for (const node of after.nodes) {
    if (!isPlayable(node.kind)) continue;
    const now = stagesReachedFrom(after, node.id);
    const missing = [...stagesReachedFrom(before, node.id)].filter((id) => stillStage(id) && !now.has(id));
    if (missing.length > 0) lost.set(node.id, new Set(missing));
  }
  if (lost.size === 0) return after;

  const edges = [...after.edges];
  for (const [nodeId, stages] of lost) {
    const children = after.edges.filter((edge) => edge.source === nodeId && kinds.get(edge.target) === 'fx');
    for (const stageId of stages) {
      // A child FX that lost the same stage gets the edge instead, and this card plays through it.
      if (children.some((edge) => lost.get(edge.target)?.has(stageId))) continue;
      edges.push({ id: makeEdgeId(edges), source: nodeId, target: stageId });
    }
  }
  return { ...after, edges };
}
