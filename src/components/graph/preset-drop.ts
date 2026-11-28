import { useCallback, type DragEvent } from 'react';
import { useReactFlow } from '@xyflow/react';
import type { NodePosition, PatchDocument, StageNode } from '../../model/schema';
import { TRANSITION_KITS } from '../../presets/transition-kits';
import { KIT_CARD_STEP_X, usePatchStore } from '../../store/usePatchStore';
import { findDrawerItem } from '../drawer/preset-catalog';
import { cableGeometries, sizeForKind, sizeOf } from './canvas-hooks';
import type { NodeSize } from './flow-graph';
import { PRESET_DRAG_MIME, findNearestCable, type Point } from './splice';

/** A drop this close to a stage card (flow units) still counts as aimed at that stage. */
export const STAGE_DROP_REACH = 80;
/** Space left between a card parked beside a stage and the stage itself. */
const STAGE_PARK_GAP = 60;

export type DropPlan =
  | { kind: 'sound' | 'fx'; presetId: string; stageId: string | undefined; position: NodePosition }
  | { kind: 'splice'; presetId: string; edgeId: string }
  | { kind: 'kit'; kitId: string; stageId: string; position: NodePosition };

interface StageHit {
  stage: StageNode;
  distance: number;
}

function distanceToRect(point: Point, origin: Point, size: NodeSize): number {
  const dx = Math.max(origin.x - point.x, 0, point.x - (origin.x + size.width));
  const dy = Math.max(origin.y - point.y, 0, point.y - (origin.y + size.height));
  return Math.hypot(dx, dy);
}

function nearestStage(doc: PatchDocument, measured: ReadonlyMap<string, NodeSize>, point: Point): StageHit | null {
  return doc.nodes
    .filter((node): node is StageNode => node.kind === 'stage')
    .map((stage) => ({ stage, distance: distanceToRect(point, stage.position, sizeOf(doc, measured, stage.id)) }))
    .reduce<StageHit | null>((best, hit) => (!best || hit.distance < best.distance ? hit : best), null);
}

/** Left of the stage, centred on the drop height, so the new card never covers the stage. */
function parkBeside(stage: StageNode, point: Point, size: NodeSize, columns = 1): NodePosition {
  const width = columns > 1 ? columns * KIT_CARD_STEP_X : size.width + STAGE_PARK_GAP;
  return { x: stage.position.x - width, y: point.y - size.height / 2 };
}

/**
 * Where a preset dragged from the drawer goes. Inside or near a stage card it wires to that
 * stage; an FX near a cable splices into it; otherwise it lands at the drop point and a sound
 * or kit wires to the stage in focus.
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
  const hit = nearestStage(doc, measured, point);
  const aimed = hit && hit.distance <= STAGE_DROP_REACH ? hit.stage : null;
  const onCard = hit && hit.distance === 0 ? hit.stage : null;

  if (item.kind === 'kit') {
    const columns = TRANSITION_KITS.find((kit) => kit.id === item.id)?.presetIds.length ?? 1;
    const at = onCard ? parkBeside(onCard, point, sizeForKind('sound'), columns) : position;
    return { kind: 'kit', kitId: item.id, stageId: aimed?.id ?? focusStageId, position: at };
  }
  const size = sizeForKind(item.kind);
  if (onCard) return { kind: item.kind, presetId: item.id, stageId: onCard.id, position: parkBeside(onCard, point, size) };
  if (item.kind === 'fx') {
    const edgeId = findNearestCable(point, cableGeometries(doc, measured));
    if (edgeId) return { kind: 'splice', presetId: item.id, edgeId };
  }
  if (aimed) return { kind: item.kind, presetId: item.id, stageId: aimed.id, position: parkBeside(aimed, point, size) };
  return { kind: item.kind, presetId: item.id, stageId: item.kind === 'sound' ? focusStageId : undefined, position };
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
