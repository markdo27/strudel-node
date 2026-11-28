import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { usePatchStore } from '../store/usePatchStore';
import { useFocusStageId } from './drawer/focus-stage';
import { runGuideAction, selectGuideView } from './guide/guide-view';
import { GUIDE_LABELS } from './ui-labels';

/**
 * One hint for the stage in focus, with a 1-click quick-add. Built from the set and the
 * transport snapshot only (never the audio frame bus), so it re-renders when the advice changes.
 */
export function SmartGuidePill() {
  const focusStageId = useFocusStageId();
  const view = usePatchStore(useShallow((s) => selectGuideView(s.doc, focusStageId)));
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);

  if (view.key === dismissedKey) return null;

  return (
    <div className="smart-guide" role="status" aria-label={GUIDE_LABELS.region}>
      <span className="sg-tag">{GUIDE_LABELS.tag(view.stageLabel)}</span>
      <span className="sg-text">{view.message}</span>
      {view.actionKind === 'none' ? null : (
        <button type="button" className="btn sg-add" data-action="guide-add" onClick={() => runGuideAction(view)}>
          {view.actionLabel}
        </button>
      )}
      <button
        type="button"
        className="btn sg-dismiss"
        data-action="guide-dismiss"
        title={GUIDE_LABELS.dismissTitle}
        aria-label={GUIDE_LABELS.dismissTitle}
        onClick={() => setDismissedKey(view.key)}
      >
        {GUIDE_LABELS.dismiss}
      </button>
    </div>
  );
}

export default SmartGuidePill;
