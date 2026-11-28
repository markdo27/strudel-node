import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { useReactFlow, type NodeChange, type OnNodeDrag } from '@xyflow/react';
import type { PatchDocument } from '../../model/schema';
import { analyzeTopology, type TopologyAnalysis } from '../../model/topology';
import { getPresetById } from '../../presets/sound-presets';
import { usePatchStore } from '../../store/usePatchStore';
import { canDeleteSelection, resolveShortcut } from '../keyboard';
import type { NodeSize } from './flow-graph';
import type { StudioFlowNode } from './flow-types';
import { isLayoutOnlyChange } from './highlight';
import {
  PRESET_DRAG_MIME,
  findNearestCable,
  isUnwiredFx,
  type CableGeometry,
  type Point,
} from './splice';

/** Sizes used before React Flow has measured a card. */
const FALLBACK_SIZE: Record<string, NodeSize> = {
  sound: { width: 290, height: 150 },
  fx: { width: 260, height: 110 },
  stage: { width: 230, height: 110 },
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

export function sizeOf(doc: PatchDocument, measured: ReadonlyMap<string, NodeSize>, nodeId: string): NodeSize {
  const known = measured.get(nodeId);
  if (known) return known;
  const kind = doc.nodes.find((n) => n.id === nodeId)?.kind;
  return (kind && FALLBACK_SIZE[kind]) ?? DEFAULT_SIZE;
}

/** Where each signal cable runs on the canvas: right edge of the source to left edge of the target. */
export function cableGeometries(doc: PatchDocument, measured: ReadonlyMap<string, NodeSize>): CableGeometry[] {
  const byId = new Map(doc.nodes.map((n) => [n.id, n]));
  return doc.edges.flatMap((edge) => {
    const source = byId.get(edge.source);
    const target = byId.get(edge.target);
    if (!source || !target) return [];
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
      setTarget(findNearestCable(centre, cableGeometries(doc, measured)));
    },
    [measured, setTarget],
  );

  const onNodeDragStop = useCallback<OnNodeDrag<StudioFlowNode>>(
    (_event, node) => {
      const edgeId = targetRef.current;
      setTarget(null);
      if (!edgeId) return;
      usePatchStore.getState().spliceExistingFx(edgeId, node.id);
    },
    [setTarget],
  );

  return { spliceEdgeId, onNodeDrag, onNodeDragStop };
}

/**
 * Drop target for preset cards dragged in from the preset drawer (Task 9).
 * FX dropped on a cable splice into it; anything else lands where it was dropped.
 */
export function usePresetDrop(
  measured: ReadonlyMap<string, NodeSize>,
  focusStageId: string,
): { onDragOver: (event: DragEvent) => void; onDrop: (event: DragEvent) => void } {
  const { screenToFlowPosition } = useReactFlow();

  const onDragOver = useCallback((event: DragEvent) => {
    if (!event.dataTransfer.types.includes(PRESET_DRAG_MIME)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  }, []);

  const onDrop = useCallback(
    (event: DragEvent) => {
      const presetId = event.dataTransfer.getData(PRESET_DRAG_MIME);
      if (!presetId) return;
      event.preventDefault();
      const preset = getPresetById(presetId);
      if (!preset) return;
      const store = usePatchStore.getState();
      const position = screenToFlowPosition({ x: event.clientX, y: event.clientY });
      if (preset.kind === 'fx') {
        const edgeId = findNearestCable(position, cableGeometries(store.doc, measured));
        if (edgeId) store.spliceFxOntoEdge(edgeId, presetId);
        else store.addFxFromPreset(presetId, undefined, position);
        return;
      }
      store.addSoundFromPreset(presetId, focusStageId, position);
    },
    [focusStageId, measured, screenToFlowPosition],
  );

  return { onDragOver, onDrop };
}

/**
 * Delete / Backspace removes the selected cable, else the selected card, but only while
 * the canvas has the keyboard: never from a card control or a text box.
 */
export function useDeleteShortcut(selectedEdgeId: string | null, clearEdge: () => void): void {
  const edgeRef = useRef(selectedEdgeId);
  edgeRef.current = selectedEdgeId;

  useEffect(() => {
    let lastPointerTarget: EventTarget | null = null;
    const onPointerDown = (event: PointerEvent) => {
      lastPointerTarget = event.target;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (resolveShortcut(event) !== 'delete') return;
      if (!canDeleteSelection(document.activeElement, lastPointerTarget)) return;
      const store = usePatchStore.getState();
      if (edgeRef.current) {
        event.preventDefault();
        store.removeEdge(edgeRef.current);
        clearEdge();
        return;
      }
      if (store.selectedNodeId) {
        event.preventDefault();
        store.removeNode(store.selectedNodeId);
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [clearEdge]);
}
