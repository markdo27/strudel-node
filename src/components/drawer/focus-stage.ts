import { useShallow } from 'zustand/react/shallow';
import type { PatchDocument, StageKind, StageNode } from '../../model/schema';
import { usePickedStage } from '../../store/picked-stage';
import { usePatchStore } from '../../store/usePatchStore';
import { resolveFocusStageId } from '../graph/highlight';
import { useTransportSnapshot } from '../visual-bus';

export interface FocusStage {
  id: string;
  label: string;
  kind: StageKind;
}

function stagesOf(doc: PatchDocument): StageNode[] {
  return doc.nodes.filter((node): node is StageNode => node.kind === 'stage');
}

/** The stage with this id, else the first stage of the song, else any stage. */
export function selectFocusStage(doc: PatchDocument, focusId: string): FocusStage | null {
  const stages = stagesOf(doc);
  const byId = (id: string) => stages.find((stage) => stage.id === id);
  const stage = byId(focusId) ?? doc.stageOrder.map(byId).find(Boolean) ?? stages[0];
  return stage ? { id: stage.id, label: stage.label, kind: stage.stageKind } : null;
}

/**
 * The drawer's target: the part the user picked by hand, as long as it still exists.
 * With no pick, it follows the music: the playing part, else the set's current part.
 */
export function resolveDrawerStageId(
  doc: PatchDocument,
  pickedStageId: string | null,
  playing: boolean,
  currentStageId: string | null,
): string {
  if (pickedStageId && stagesOf(doc).some((stage) => stage.id === pickedStageId)) return pickedStageId;
  return resolveFocusStageId(playing, currentStageId, doc.transport.activeStageId);
}

export function useFocusStageId(): string {
  const snapshot = useTransportSnapshot();
  const picked = usePickedStage((s) => s.pickedStageId);
  return usePatchStore((s) => resolveDrawerStageId(s.doc, picked, snapshot.playing, snapshot.currentStageId));
}

export function useFocusStage(): FocusStage | null {
  const focusId = useFocusStageId();
  return usePatchStore(useShallow((s) => selectFocusStage(s.doc, focusId)));
}
