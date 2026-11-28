import { useEffect, useRef } from 'react';
import type { PatchDocument } from '../../model/schema';
import { usePatchStore } from '../../store/usePatchStore';
import { sizeOf } from './canvas-hooks';
import { computeDeepPush, mergePushRecords, planPushRestore, type LayoutBox, type PushRecord } from './deep-push';
import type { NodeSize } from './flow-graph';

type PushRecords = ReadonlyMap<string, readonly PushRecord[]>;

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
function restoreClosedPanels(records: PushRecords, open: ReadonlySet<string>): PushRecords {
  const closed = [...records.keys()].filter((id) => !open.has(id));
  if (closed.length === 0) return records;
  for (const id of closed) {
    const positions = new Map(usePatchStore.getState().doc.nodes.map((node) => [node.id, node.position]));
    applyMoves(planPushRestore(records.get(id) ?? [], (nodeId) => positions.get(nodeId)));
  }
  return new Map([...records].filter(([id]) => open.has(id)));
}

/**
 * Opening Deep on a card pushes the cards below it in the same column down by the measured
 * overlap; closing it puts them back unless the user has moved them since.
 */
export function useDeepPanelPush(doc: PatchDocument, measured: ReadonlyMap<string, NodeSize>): void {
  const records = useRef<PushRecords>(new Map());
  const handledHeights = useRef<ReadonlyMap<string, number>>(new Map());

  useEffect(() => {
    const open = openPanelIds(doc);
    records.current = restoreClosedPanels(records.current, open);

    const heights = new Map([...handledHeights.current].filter(([id]) => open.has(id)));
    for (const id of open) {
      const height = measured.get(id)?.height;
      if (height === undefined || heights.get(id) === height) continue;
      heights.set(id, height);
      const boxes = layoutBoxes(usePatchStore.getState().doc, measured);
      const self = boxes.find((box) => box.id === id);
      if (!self) continue;
      const moves = computeDeepPush(self, boxes);
      if (moves.length === 0) continue;
      applyMoves(moves);
      records.current = new Map(records.current).set(id, mergePushRecords(records.current.get(id) ?? [], moves));
    }
    handledHeights.current = heights;
  }, [doc, measured]);
}
