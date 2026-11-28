import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { NodeChange, OnNodeDrag } from '@xyflow/react';
import type { PatchDocument } from '../../model/schema';
import { analyzeTopology, type TopologyAnalysis } from '../../model/topology';
import { selectedIdsOf } from '../../store/selection';
import { usePatchStore } from '../../store/usePatchStore';
import { canDeleteSelection, resolveShortcut } from '../keyboard';
import type { NodeSize } from './flow-graph';
import type { StudioFlowNode } from './flow-types';
import { isLayoutOnlyChange } from './highlight';
import { masterCableSource, masterCables } from './master-cables';
import { findNearestCable, isUnwiredFx, type CableGeometry, type Point } from './splice';

/** Sizes used before React Flow has measured a card. */
const FALLBACK_SIZE: Record<string, NodeSize> = {
  sound: { width: 290, height: 150 },
  fx: { width: 260, height: 110 },
  master: { width: 230, height: 110 },
};
const DEFAULT_SIZE: NodeSize = { width: 220, height: 110 };

/** Topology only depends on sound, wiring and stage data, so dragging a card reuses it. */
export function useStableTopology(doc: PatchDocument): TopologyAnalysis {
  const cache = useRef<{ doc: PatchDocument; topology: TopologyAnalysis } | null>(null);
  return useMemo(() => {
    const previous = cache.current;
    if (previous && (previous.doc === doc || isLayoutOnlyChange(previous.doc, doc))) {
      cache.current = { doc, topology: previous.topology };
      return previous.topology;
    }
    const topology = analyzeTopology(doc);
    cache.current = { doc, topology };
    return topology;
  }, [doc]);
}

/** Card sizes React Flow reports, kept so the next node list carries them back. */
export function useMeasuredSizes(): [ReadonlyMap<string, NodeSize>, (changes: NodeChange<StudioFlowNode>[]) => void] {
  const [measured, setMeasured] = useState<ReadonlyMap<string, NodeSize>>(() => new Map());
  const applyDimensions = useCallback((changes: NodeChange<StudioFlowNode>[]) => {
    const sizes = changes.flatMap((change) =>
      change.type === 'dimensions' && change.dimensions ? [{ id: change.id, size: change.dimensions }] : [],
    );
    if (sizes.length === 0) return;
    setMeasured((previous) => {
      const changed = sizes.some(({ id, size }) => {
        const old = previous.get(id);
        return !old || old.width !== size.width || old.height !== size.height;
      });
      if (!changed) return previous;
      const next = new Map(previous);
      for (const { id, size } of sizes) next.set(id, { width: size.width, height: size.height });
      return next;
    });
  }, []);
  return [measured, applyDimensions];
}

/** The size a card of this kind has before React Flow measures it. */
export function sizeForKind(kind: string | undefined): NodeSize {
  return (kind && FALLBACK_SIZE[kind]) || DEFAULT_SIZE;
}

export function sizeOf(doc: PatchDocument, measured: ReadonlyMap<string, NodeSize>, nodeId: string): NodeSize {
  return measured.get(nodeId) ?? sizeForKind(doc.nodes.find((n) => n.id === nodeId)?.kind);
}

/**
 * Where each visible cable runs on the canvas: right edge of the source to left edge of the
 * target. Cables into a stage are drawn on TRACKS, not here, so they are left out.
 */
export function cableGeometries(doc: PatchDocument, measured: ReadonlyMap<string, NodeSize>): CableGeometry[] {
  const byId = new Map(doc.nodes.map((n) => [n.id, n]));
  return doc.edges.flatMap((edge) => {
    const source = byId.get(edge.source);
    const target = byId.get(edge.target);
    if (!source || !target || target.kind === 'stage') return [];
    const sourceSize = sizeOf(doc, measured, source.id);
    const targetSize = sizeOf(doc, measured, target.id);
    return [
      {
        id: edge.id,
        source: { x: source.position.x + sourceSize.width, y: source.position.y + sourceSize.height / 2 },
        target: { x: target.position.x, y: target.position.y + targetSize.height / 2 },
      },
    ];
  });
}

/** Where each display cable into MASTER OUT runs (see master-cables.ts). */
export function masterCableGeometries(doc: PatchDocument, measured: ReadonlyMap<string, NodeSize>): CableGeometry[] {
  const byId = new Map(doc.nodes.map((n) => [n.id, n]));
  return masterCables(doc).flatMap((cable) => {
    const source = byId.get(cable.source);
    const target = byId.get(cable.target);
    if (!source || !target || target.kind === 'stage' || source.kind === 'stage') return [];
    const sourceSize = sizeOf(doc, measured, source.id);
    const targetSize = sizeOf(doc, measured, target.id);
    return [
      {
        id: cable.id,
        source: { x: source.position.x + sourceSize.width, y: source.position.y + sourceSize.height / 2 },
        target: { x: target.position.x, y: target.position.y + targetSize.height / 2 },
      },
    ];
  });
}

/** The cable an FX lands on: a real cable wins, else a display cable into master. */
export function findDropCable(point: Point, doc: PatchDocument, measured: ReadonlyMap<string, NodeSize>): string | null {
  return findNearestCable(point, cableGeometries(doc, measured)) ?? findNearestCable(point, masterCableGeometries(doc, measured));
}

/**
 * Puts a free FX card into the cable it was dropped on, as one undo step. On a display cable
 * into master the FX goes right after that cable's source and takes over its parts.
 */
export function insertExistingFx(edgeId: string, fxId: string): boolean {
  const store = usePatchStore.getState();
  const source = masterCableSource(edgeId);
  if (source) return store.connectEdge(source, fxId, { keepStages: true });
  return store.spliceExistingFx(edgeId, fxId);
}

/** Drag a free FX card onto a cable to drop it into the chain. */
export function useFxSpliceDrag(measured: ReadonlyMap<string, NodeSize>): {
  spliceEdgeId: string | null;
  onNodeDrag: OnNodeDrag<StudioFlowNode>;
  onNodeDragStop: OnNodeDrag<StudioFlowNode>;
} {
  const [spliceEdgeId, setSpliceEdgeId] = useState<string | null>(null);
  const targetRef = useRef<string | null>(null);

  const setTarget = useCallback((edgeId: string | null) => {
    if (targetRef.current === edgeId) return;
    targetRef.current = edgeId;
    setSpliceEdgeId(edgeId);
  }, []);

  const onNodeDrag = useCallback<OnNodeDrag<StudioFlowNode>>(
    (_event, node) => {
      const doc = usePatchStore.getState().doc;
      if (node.type !== 'fx' || !isUnwiredFx(doc, node.id)) {
        setTarget(null);
        return;
      }
      const size = sizeOf(doc, measured, node.id);
      const centre: Point = { x: node.position.x + size.width / 2, y: node.position.y + size.height / 2 };
      setTarget(findDropCable(centre, doc, measured));
    },
    [measured, setTarget],
  );

  const onNodeDragStop = useCallback<OnNodeDrag<StudioFlowNode>>(
    (_event, node) => {
      const edgeId = targetRef.current;
      setTarget(null);
      if (!edgeId) return;
      insertExistingFx(edgeId, node.id);
    },
    [setTarget],
  );

  return { spliceEdgeId, onNodeDrag, onNodeDragStop };
}

/**
 * Delete / Backspace removes the selected cable, else the selected card, but only while
 * the canvas has the keyboard: never from a card control or a text box.
 */
/** Esc drops the card and cable selection, unless a dialog or a text field has the key. */
function clearSelectionOnEscape(event: KeyboardEvent, lastPointerTarget: EventTarget | null, clearEdge: () => void): void {
  if (!canDeleteSelection(document.activeElement, lastPointerTarget)) return;
  const store = usePatchStore.getState();
  if (selectedIdsOf(store).length === 0) {
    clearEdge();
    return;
  }
  event.preventDefault();
  store.setSelectedNodes([]);
  clearEdge();
}

export function useDeleteShortcut(selectedEdgeId: string | null, clearEdge: () => void): void {
  const edgeRef = useRef(selectedEdgeId);
  edgeRef.current = selectedEdgeId;

  useEffect(() => {
    let lastPointerTarget: EventTarget | null = null;
    const onPointerDown = (event: PointerEvent) => {
      lastPointerTarget = event.target;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        clearSelectionOnEscape(event, lastPointerTarget, clearEdge);
        return;
      }
      if (resolveShortcut(event) !== 'delete') return;
      if (!canDeleteSelection(document.activeElement, lastPointerTarget)) return;
      const store = usePatchStore.getState();
      if (edgeRef.current) {
        event.preventDefault();
        store.removeEdge(edgeRef.current);
        clearEdge();
        return;
      }
      const selected = selectedIdsOf(store);
      if (selected.length === 0) return;
      event.preventDefault();
      if (selected.length === 1) store.removeNode(selected[0]);
      else store.removeNodes(selected);
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [clearEdge]);
}
