import { useShallow } from 'zustand/react/shallow';
import type { PatchDocument, StageKind, StageNode } from '../../model/schema';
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

/** The playing stage while the set plays, else the stage the player picked. */
export function useFocusStageId(): string {
  const snapshot = useTransportSnapshot();
  const activeStageId = usePatchStore((s) => s.doc.transport.activeStageId);
  return resolveFocusStageId(snapshot.playing, snapshot.currentStageId, activeStageId);
}

export function useFocusStage(): FocusStage | null {
  const focusId = useFocusStageId();
  return usePatchStore(useShallow((s) => selectFocusStage(s.doc, focusId)));
}
