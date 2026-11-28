import type { PatchDocument } from '../model/schema';

export interface BulkRemoveResult {
  doc: PatchDocument;
  removedIds: string[];
  /** The Master card was in the selection and stayed. */
  keptMaster: boolean;
  /** Every stage was selected, so the first one in song order stayed. */
  keptStageId: string | null;
}

/**
 * Remove many cards in one step. The Master card always stays, and at least one stage
 * stays so the set can still play. Returns the same doc when nothing could be removed.
 */
export function removeNodesFromDoc(doc: PatchDocument, ids: readonly string[]): BulkRemoveResult {
  const wanted = new Set(ids);
  const keptMaster = doc.nodes.some((n) => n.kind === 'master' && wanted.has(n.id));
  const stageIds = doc.nodes.filter((n) => n.kind === 'stage').map((n) => n.id);
  const survivingStages = stageIds.filter((id) => !wanted.has(id));

  let keptStageId: string | null = null;
  if (stageIds.length > 0 && survivingStages.length === 0) {
    keptStageId = doc.stageOrder.find((id) => stageIds.includes(id)) ?? stageIds[0];
  }

  const removable = new Set(
    doc.nodes.filter((n) => wanted.has(n.id) && n.kind !== 'master' && n.id !== keptStageId).map((n) => n.id),
  );
  if (removable.size === 0) return { doc, removedIds: [], keptMaster, keptStageId };

  const stageOrder = doc.stageOrder.filter((id) => !removable.has(id));
  const activeStageId = removable.has(doc.transport.activeStageId)
    ? nextActiveStage(doc, stageOrder)
    : doc.transport.activeStageId;

  return {
    doc: {
      ...doc,
      transport: { ...doc.transport, activeStageId },
      stageOrder,
      nodes: doc.nodes.filter((n) => !removable.has(n.id)),
      edges: doc.edges.filter((e) => !removable.has(e.source) && !removable.has(e.target)),
    },
    removedIds: [...removable],
    keptMaster,
    keptStageId,
  };
}

/** The stage that took the removed active stage's place in song order, else the last one left. */
function nextActiveStage(doc: PatchDocument, stageOrder: readonly string[]): string {
  const oldIndex = Math.max(0, doc.stageOrder.indexOf(doc.transport.activeStageId));
  const survivors = new Set(stageOrder);
  const after = doc.stageOrder.slice(oldIndex).find((id) => survivors.has(id));
  return after ?? stageOrder[stageOrder.length - 1] ?? doc.transport.activeStageId;
}
