import { liveEngine } from '../../audio/live-engine';
import { stageSpans } from '../../model/arrangement';
import { usePickedStage } from '../../store/picked-stage';
import { usePatchStore } from '../../store/usePatchStore';
import { getTransportSnapshot } from '../visual-bus';

/** Pick a part: it becomes the drawer's target, and while playing the song moves there next. */
export function launchPart(stageId: string): void {
  usePickedStage.getState().pickStage(stageId);
  usePatchStore.getState().setActiveStage(stageId);
  if (liveEngine.isPlaying()) liveEngine.queueStage(stageId);
}

/** Song order of the parts. */
function partIds(): string[] {
  return stageSpans(usePatchStore.getState().doc).spans.map((span) => span.id);
}

/** Launch part number `n` (1-based). False when the song has fewer parts. */
export function launchPartNumber(n: number): boolean {
  const id = partIds()[n - 1];
  if (!id) return false;
  launchPart(id);
  return true;
}

/** While playing, the part coming up next (or the one you hear); else the part you picked. */
function currentPartId(): string {
  const snapshot = getTransportSnapshot();
  const { activeStageId } = usePatchStore.getState().doc.transport;
  if (!snapshot.playing) return activeStageId;
  return snapshot.pendingStageId ?? snapshot.currentStageId ?? activeStageId;
}

/** Previous (-1) or next (+1) part, stopping at the ends. False when there is nowhere to go. */
export function launchPartBy(step: -1 | 1): boolean {
  const ids = partIds();
  const at = ids.indexOf(currentPartId());
  const id = ids[at < 0 ? 0 : at + step];
  if (!id) return false;
  launchPart(id);
  return true;
}
