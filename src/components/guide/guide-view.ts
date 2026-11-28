import type { PatchDocument } from '../../model/schema';
import { computeSmartGuide } from '../../model/smart-guide';
import { getPresetById } from '../../presets/sound-presets';
import { usePatchStore } from '../../store/usePatchStore';
import { cachedTopology } from '../graph/topology-cache';
import { SOUND_CARD_LABELS } from '../ui-labels';

/** The guide's hints still name the old card buttons; show the words the cards use now. */
export function plainGuideWords(message: string): string {
  return message.replace(/\bInspire\b/g, SOUND_CARD_LABELS.inspire);
}

export type GuideActionKind = 'add-preset' | 'add-kit' | 'unplug-kick' | 'none';

/** One smart guide hint as flat values, so a shallow compare tells when it really changed. */
export interface GuideView {
  /** Changes whenever the hint does; a dismissed hint stays hidden until this changes. */
  key: string;
  stageLabel: string;
  message: string;
  actionLabel: string;
  actionKind: GuideActionKind;
  presetId: string;
  kitId: string;
  targetStageId: string;
}

function actionKindOf(action: { kind?: GuideActionKind; presetId?: string; kitId?: string }): GuideActionKind {
  if (action.kind) return action.kind;
  if (action.kitId) return 'add-kit';
  return action.presetId ? 'add-preset' : 'none';
}

/** The hint for the stage in focus (the playing stage while the set plays). */
export function selectGuideView(doc: PatchDocument, focusStageId: string): GuideView {
  const focused =
    doc.transport.activeStageId === focusStageId
      ? doc
      : { ...doc, transport: { ...doc.transport, activeStageId: focusStageId } };
  const advice = computeSmartGuide(focused, cachedTopology(doc));
  const action = advice.quickAction;
  return {
    key: `${advice.stageId}|${advice.message}`,
    stageLabel: advice.stageLabel,
    message: plainGuideWords(advice.message),
    actionLabel: action?.label ?? '',
    actionKind: action ? actionKindOf(action) : 'none',
    presetId: action?.presetId ?? '',
    kitId: action?.kitId ?? '',
    targetStageId: action?.targetStageId ?? '',
  };
}

/** The pill's quick-add: each one is a single store action, so one undo step. */
export function runGuideAction(view: GuideView): void {
  const store = usePatchStore.getState();
  switch (view.actionKind) {
    case 'add-kit':
      store.addTransitionKit(view.kitId, view.targetStageId);
      return;
    case 'unplug-kick':
      store.unplugKickFromStage(view.targetStageId);
      return;
    case 'add-preset': {
      const preset = getPresetById(view.presetId);
      if (preset?.kind === 'fx') store.addFxFromPreset(view.presetId, view.targetStageId);
      else store.addSoundFromPreset(view.presetId, view.targetStageId);
      return;
    }
    case 'none':
      return;
  }
}
