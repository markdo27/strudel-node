import type { PatchDocument } from '../model/schema';

/**
 * Which cards are selected. `selectedNodeIds` is the whole set (a box drag can pick many);
 * `selectedNodeId` is the one card when exactly one is picked, else null.
 */
export interface SelectionState {
  selectedNodeId: string | null;
  selectedNodeIds: string[];
}

export function selectOnly(nodeId: string | null): SelectionState {
  return { selectedNodeId: nodeId, selectedNodeIds: nodeId ? [nodeId] : [] };
}

export function selectMany(nodeIds: readonly string[]): SelectionState {
  const unique = [...new Set(nodeIds)];
  return { selectedNodeId: unique.length === 1 ? unique[0] : null, selectedNodeIds: unique };
}

/** The selection with the given cards taken out (they were removed from the set). */
export function dropFromSelection(state: SelectionState, removedIds: readonly string[]): SelectionState {
  const removed = new Set(removedIds);
  return selectMany(state.selectedNodeIds.filter((id) => !removed.has(id)));
}

/** The selection limited to cards that still exist in `doc` (after undo or redo). */
export function keepExistingSelection(state: SelectionState, doc: PatchDocument): SelectionState {
  const present = new Set(doc.nodes.map((n) => n.id));
  return selectMany(selectedIdsOf(state).filter((id) => present.has(id)));
}

/** The selected ids, falling back to the single card for state that only set `selectedNodeId`. */
export function selectedIdsOf(state: SelectionState): string[] {
  if (state.selectedNodeIds.length > 0) return state.selectedNodeIds;
  return state.selectedNodeId ? [state.selectedNodeId] : [];
}

export function sameSelection(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((id) => set.has(id));
}
