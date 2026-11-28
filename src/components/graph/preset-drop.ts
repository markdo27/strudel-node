import { useCallback, type DragEvent } from 'react';
import { useReactFlow } from '@xyflow/react';
import type { FxNode, NodePosition, PatchDocument, SoundNode } from '../../model/schema';
import { usePatchStore } from '../../store/usePatchStore';
import { findDrawerItem } from '../drawer/preset-catalog';
import { findDropCable, sizeOf } from './canvas-hooks';
import type { NodeSize } from './flow-graph';
import { masterCableSource } from './master-cables';
import { PRESET_DRAG_MIME, type Point } from './splice';

/** An FX dropped this close to a sound or FX card (flow units) goes right after that card. */
export const CARD_DROP_REACH = 24;

export type DropPlan =
  | { kind: 'sound' | 'fx'; presetId: string; stageId: string | undefined; position: NodePosition }
  | { kind: 'splice'; presetId: string; edgeId: string }
  | { kind: 'attach'; presetId: string; afterId: string }
  | { kind: 'kit'; kitId: string; stageId: string; position: NodePosition };

function distanceToRect(point: Point, origin: Point, size: NodeSize): number {
  const dx = Math.max(origin.x - point.x, 0, point.x - (origin.x + size.width));
  const dy = Math.max(origin.y - point.y, 0, point.y - (origin.y + size.height));
  return Math.hypot(dx, dy);
}

/** The sound or FX card under (or right next to) the drop point, if any. */
function cardUnder(doc: PatchDocument, measured: ReadonlyMap<string, NodeSize>, point: Point): string | null {
  let best: { id: string; distance: number } | null = null;
  for (const node of doc.nodes) {
    if (node.kind !== 'sound' && node.kind !== 'fx') continue;
    const card = node as SoundNode | FxNode;
    const distance = distanceToRect(point, card.position, sizeOf(doc, measured, card.id));
    if (distance <= CARD_DROP_REACH && (!best || distance < best.distance)) best = { id: card.id, distance };
  }
  return best?.id ?? null;
}

/**
 * Where a preset dragged from the drawer goes on the SOUND screen (stages live on TRACKS).
 * A sound or kit lands at the drop point and plays in the stage in focus. An FX dropped on a
 * card goes right after it, near a cable it splices in (a faint cable into master puts it after
 * that cable's source), otherwise it waits on its own.
 */
export function planPresetDrop(
  doc: PatchDocument,
  measured: ReadonlyMap<string, NodeSize>,
  presetId: string,
  point: Point,
  focusStageId: string,
): DropPlan | null {
  const item = findDrawerItem(presetId);
  if (!item) return null;
  const position = { x: point.x, y: point.y };
  if (item.kind === 'kit') return { kind: 'kit', kitId: item.id, stageId: focusStageId, position };
  if (item.kind === 'sound') return { kind: 'sound', presetId: item.id, stageId: focusStageId, position };
  const afterId = cardUnder(doc, measured, point);
  if (afterId) return { kind: 'attach', presetId: item.id, afterId };
  const edgeId = findDropCable(point, doc, measured);
  const masterSource = edgeId ? masterCableSource(edgeId) : null;
  if (masterSource) return { kind: 'attach', presetId: item.id, afterId: masterSource };
  if (edgeId) return { kind: 'splice', presetId: item.id, edgeId };
  return { kind: 'fx', presetId: item.id, stageId: undefined, position };
}

/** Runs a drop plan through the store; each plan is one undo step. Returns the new card ids. */
export function applyDropPlan(plan: DropPlan): string[] {
  const store = usePatchStore.getState();
  const single = (id: string | null) => (id ? [id] : []);
  switch (plan.kind) {
    case 'kit':
      return store.addTransitionKit(plan.kitId, plan.stageId, plan.position);
    case 'splice':
      return single(store.spliceFxOntoEdge(plan.edgeId, plan.presetId));
    case 'attach':
      return single(store.attachFxFromPreset(plan.afterId, plan.presetId));
    case 'fx':
      return single(store.addFxFromPreset(plan.presetId, plan.stageId, plan.position));
    case 'sound':
      return single(store.addSoundFromPreset(plan.presetId, plan.stageId, plan.position));
  }
}

/** Drop target for presets and kits dragged in from the preset drawer. */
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
      const point = screenToFlowPosition({ x: event.clientX, y: event.clientY });
      const plan = planPresetDrop(usePatchStore.getState().doc, measured, presetId, point, focusStageId);
      if (plan) applyDropPlan(plan);
    },
    [focusStageId, measured, screenToFlowPosition],
  );

  return { onDragOver, onDrop };
}
