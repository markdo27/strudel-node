import type { PatchDocument, StageBars, StageKind, StageNode, StudioEdge, StudioNode } from '../model/schema';

/** Pure edits of the song's parts. The store wraps each one in a single undo step. */

type MakeNodeId = (prefix: string, nodes: readonly StudioNode[]) => string;
type MakeEdgeId = (edges: readonly StudioEdge[]) => string;

/** Column for a new part card when the song has none yet (matches the starter sets). */
const DEFAULT_STAGE_X = 1100;
const STAGE_ROW_GAP = 130;
const MASTER_CLEARANCE = 120;
const MASTER_GAP = 160;

function stageSlug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'custom'
  );
}

function stagesOf(doc: PatchDocument): StageNode[] {
  return doc.nodes.filter((node): node is StageNode => node.kind === 'stage');
}

/** A new part at the end of the song. Master moves down so the old canvas layout stays clear. */
export function addStageToDoc(
  doc: PatchDocument,
  name: string,
  kind: StageKind,
  bars: StageBars,
  makeNodeId: MakeNodeId,
): { doc: PatchDocument; id: string } {
  const id = makeNodeId(`stage-${stageSlug(name)}`, doc.nodes);
  const stages = stagesOf(doc);
  const maxStageY = stages.length > 0 ? Math.max(...stages.map((s) => s.position.y)) : -70;
  const newY = maxStageY + STAGE_ROW_GAP;
  const newStage: StageNode = {
    id,
    kind: 'stage',
    stageKind: kind,
    label: name.trim() || 'STAGE',
    bars,
    position: { x: stages[0]?.position.x ?? DEFAULT_STAGE_X, y: newY },
  };
  const moved = doc.nodes.map((node) =>
    node.kind === 'master' && node.position.y <= newY + MASTER_CLEARANCE
      ? { ...node, position: { x: node.position.x, y: newY + MASTER_GAP } }
      : node,
  );
  return { doc: { ...doc, stageOrder: [...doc.stageOrder, id], nodes: [...moved, newStage] }, id };
}

/** The same parts in a new order, or the same document when the order is not usable. */
export function reorderStagesInDoc(doc: PatchDocument, stageOrder: readonly string[]): PatchDocument {
  if (stageOrder.length === 0) return doc;
  const stageIds = new Set(stagesOf(doc).map((n) => n.id));
  const unique = stageOrder.filter((id, i) => stageIds.has(id) && stageOrder.indexOf(id) === i);
  if (unique.length !== doc.stageOrder.length) return doc;
  if (unique.every((id, i) => id === doc.stageOrder[i])) return doc;
  return { ...doc, stageOrder: unique };
}

export function setStageBarsInDoc(doc: PatchDocument, stageId: string, bars: StageBars): PatchDocument {
  const target = doc.nodes.find((n) => n.id === stageId && n.kind === 'stage');
  if (!target || (target.kind === 'stage' && target.bars === bars)) return doc;
  return {
    ...doc,
    nodes: doc.nodes.map((node) => (node.id === stageId && node.kind === 'stage' ? { ...node, bars } : node)),
  };
}

/** "MAIN 2", or "MAIN 3" when a part already has that name. */
export function copyLabel(label: string, taken: ReadonlySet<string>): string {
  const base = label.trim() || 'STAGE';
  let n = 2;
  while (taken.has(`${base} ${n}`)) n += 1;
  return `${base} ${n}`;
}

/**
 * A copy of a part right after it in the song: same length and kind, and every sound and FX
 * that plays in the original plays in the copy too. Null when the id is not a part.
 */
export function duplicateStageInDoc(
  doc: PatchDocument,
  stageId: string,
  makeNodeId: MakeNodeId,
  makeEdgeId: MakeEdgeId,
): { doc: PatchDocument; id: string } | null {
  const stages = stagesOf(doc);
  const original = stages.find((stage) => stage.id === stageId);
  if (!original) return null;
  const id = makeNodeId(`stage-${stageSlug(original.label)}`, doc.nodes);
  const copy: StageNode = {
    ...original,
    id,
    label: copyLabel(original.label, new Set(stages.map((stage) => stage.label))),
    position: { x: original.position.x, y: original.position.y + STAGE_ROW_GAP / 2 },
  };
  const copiedEdges = doc.edges
    .filter((edge) => edge.target === stageId)
    .reduce<StudioEdge[]>((added, edge) => {
      const next = { id: makeEdgeId([...doc.edges, ...added]), source: edge.source, target: id };
      return [...added, next];
    }, []);
  const at = doc.stageOrder.indexOf(stageId);
  const stageOrder = at < 0 ? [...doc.stageOrder, id] : [...doc.stageOrder.slice(0, at + 1), id, ...doc.stageOrder.slice(at + 1)];
  return { doc: { ...doc, nodes: [...doc.nodes, copy], edges: [...doc.edges, ...copiedEdges], stageOrder }, id };
}
