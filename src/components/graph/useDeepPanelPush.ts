import { useEffect, useRef } from 'react';
import type { PatchDocument } from '../../model/schema';
import { usePatchStore } from '../../store/usePatchStore';
import { sizeOf } from './canvas-hooks';
import {
  computeDeepPush,
  mergePushRecords,
  planClosedPanels,
  type LayoutBox,
  type PanelPushRecords,
  type PushRecord,
} from './deep-push';
import type { NodeSize } from './flow-graph';

function layoutBoxes(doc: PatchDocument, measured: ReadonlyMap<string, NodeSize>): LayoutBox[] {
  return doc.nodes.map((node) => ({ id: node.id, x: node.position.x, y: node.position.y, ...sizeOf(doc, measured, node.id) }));
}

/** `moveNode` only changes positions: no undo step and no engine update. */
function applyMoves(moves: readonly PushRecord[]): void {
  const { moveNode } = usePatchStore.getState();
  for (const move of moves) moveNode(move.id, move.to);
}

function openPanelIds(doc: PatchDocument): Set<string> {
  return new Set(doc.nodes.flatMap((node) => (node.kind === 'sound' && node.expanded ? [node.id] : [])));
}

/** Puts back the cards pushed by panels that are now closed; returns the records still open. */
function restoreClosedPanels(records: PanelPushRecords, open: ReadonlySet<string>): PanelPushRecords {
  const positions = new Map(usePatchStore.getState().doc.nodes.map((node) => [node.id, node.position]));
  const result = planClosedPanels(records, open, (id) => positions.get(id));
  applyMoves(result.moves);
  return result.records;
}

interface PushState {
  records: PanelPushRecords;
  /** Panel height each open card was last pushed for. */
  heights: ReadonlyMap<string, number>;
}

const EMPTY_PUSH_STATE: PushState = { records: new Map(), heights: new Map() };

/** Pushes the cards below each open panel whose measured height is new; returns the updated state. */
function pushForOpenPanels(state: PushState, open: ReadonlySet<string>, measured: ReadonlyMap<string, NodeSize>): PushState {
  let records = state.records;
  const heights = new Map([...state.heights].filter(([id]) => open.has(id)));
  for (const id of open) {
    const height = measured.get(id)?.height;
    // Only a new height pushes: dragging the open card itself later does not push again.
    if (height === undefined || heights.get(id) === height) continue;
    heights.set(id, height);
    const boxes = layoutBoxes(usePatchStore.getState().doc, measured);
    const self = boxes.find((box) => box.id === id);
    if (!self) continue;
    const moves = computeDeepPush(self, boxes);
    if (moves.length === 0) continue;
    applyMoves(moves);
    records = new Map(records).set(id, mergePushRecords(records.get(id) ?? [], moves));
  }
  return { records, heights };
}

/**
 * Opening Deep on a card pushes the cards below it in the same column down by the measured
 * overlap; closing it puts them back unless the user has moved them since. Loading a whole
 * document (starter set, file, or undo/redo across a load) forgets earlier pushes, because
 * a new set can reuse the same card ids.
 */
export function useDeepPanelPush(doc: PatchDocument, measured: ReadonlyMap<string, NodeSize>): void {
  const documentLoads = usePatchStore((s) => s.documentLoads);
  const pushState = useRef<PushState>(EMPTY_PUSH_STATE);
  const seenLoads = useRef(documentLoads);

  useEffect(() => {
    if (seenLoads.current !== documentLoads) {
      seenLoads.current = documentLoads;
      pushState.current = EMPTY_PUSH_STATE;
    }
    const open = openPanelIds(doc);
    const records = restoreClosedPanels(pushState.current.records, open);
    pushState.current = pushForOpenPanels({ ...pushState.current, records }, open, measured);
  }, [doc, measured, documentLoads]);
}
