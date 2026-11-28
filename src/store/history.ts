import type { PatchDocument, SoundNode, StudioNode } from '../model/schema';

export const MAX_UNDO_HISTORY = 50;

/** The part of the store that undo and redo read and write. */
export interface HistoryState {
  doc: PatchDocument;
  past: PatchDocument[];
  future: PatchDocument[];
  selectedNodeId: string | null;
  documentLoads: number;
}

/**
 * Whole-document loads (a starter rig or a file) are not edits of the same set, so
 * stepping across one restores the snapshot exactly instead of carrying the layout over.
 * `replacedDocs` holds the document a load replaced, `loadedDocs` the one it brought in.
 */
const replacedDocs = new WeakSet<PatchDocument>();
const loadedDocs = new WeakSet<PatchDocument>();

export function pushHistory(past: readonly PatchDocument[], current: PatchDocument): PatchDocument[] {
  const next = [...past, current];
  return next.length > MAX_UNDO_HISTORY ? next.slice(next.length - MAX_UNDO_HISTORY) : next;
}

/** Call after committing a whole-document load with history. */
export function markDocumentLoad(replaced: PatchDocument, loaded: PatchDocument): void {
  replacedDocs.add(replaced);
  loadedDocs.add(loaded);
}

function carryNodeLayout(node: StudioNode, live: StudioNode | undefined): StudioNode {
  if (!live || live.kind !== node.kind) return node;
  const samePosition = live.position.x === node.position.x && live.position.y === node.position.y;
  const liveExpanded = live.kind === 'sound' ? live.expanded : undefined;
  const sameExpanded = node.kind !== 'sound' || node.expanded === liveExpanded;
  if (samePosition && sameExpanded) return node;
  const position = { x: live.position.x, y: live.position.y };
  if (node.kind === 'sound') return { ...node, position, expanded: liveExpanded } as SoundNode;
  return { ...node, position };
}

function stageExists(doc: PatchDocument, stageId: string): boolean {
  return doc.stageOrder.includes(stageId) && doc.nodes.some((n) => n.kind === 'stage' && n.id === stageId);
}

/**
 * Undo and redo bring back the music, not the room: the play mode, the playing stage
 * (when it still exists), and where each surviving card sits and whether its Deep panel
 * is open all stay as the user left them. Returns `restored` itself when nothing differs.
 */
export function carryLiveState(restored: PatchDocument, current: PatchDocument): PatchDocument {
  const liveById = new Map(current.nodes.map((node) => [node.id, node]));
  const nodes = restored.nodes.map((node) => carryNodeLayout(node, liveById.get(node.id)));
  const nodesChanged = nodes.some((node, index) => node !== restored.nodes[index]);

  const liveStage = current.transport.activeStageId;
  const activeStageId = stageExists(restored, liveStage) ? liveStage : restored.transport.activeStageId;
  const playMode = current.transport.playMode;
  const transportChanged =
    activeStageId !== restored.transport.activeStageId || playMode !== restored.transport.playMode;

  if (!nodesChanged && !transportChanged) return restored;
  return {
    ...restored,
    nodes: nodesChanged ? nodes : restored.nodes,
    transport: transportChanged ? { ...restored.transport, playMode, activeStageId } : restored.transport,
  };
}

function keepSelection(selectedNodeId: string | null, doc: PatchDocument): string | null {
  return selectedNodeId && doc.nodes.some((n) => n.id === selectedNodeId) ? selectedNodeId : null;
}

export function undoState(state: HistoryState): Partial<HistoryState> | null {
  if (state.past.length === 0) return null;
  const previous = state.past[state.past.length - 1];
  const crossesLoad = replacedDocs.has(previous);
  if (crossesLoad) loadedDocs.add(state.doc);
  const doc = crossesLoad ? previous : carryLiveState(previous, state.doc);
  return {
    doc,
    past: state.past.slice(0, -1),
    future: [state.doc, ...state.future],
    selectedNodeId: keepSelection(state.selectedNodeId, doc),
    documentLoads: crossesLoad ? state.documentLoads + 1 : state.documentLoads,
  };
}

export function redoState(state: HistoryState): Partial<HistoryState> | null {
  if (state.future.length === 0) return null;
  const next = state.future[0];
  const crossesLoad = loadedDocs.has(next);
  if (crossesLoad) replacedDocs.add(state.doc);
  const doc = crossesLoad ? next : carryLiveState(next, state.doc);
  return {
    doc,
    past: pushHistory(state.past, state.doc),
    future: state.future.slice(1),
    selectedNodeId: keepSelection(state.selectedNodeId, doc),
    documentLoads: crossesLoad ? state.documentLoads + 1 : state.documentLoads,
  };
}
