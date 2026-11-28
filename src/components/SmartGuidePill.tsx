import { useState, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { isGuideMuted, useGuidePrefs } from '../store/guide-prefs';
import { usePatchStore } from '../store/usePatchStore';
import { useFocusStageId } from './drawer/focus-stage';
import { runGuideAction, selectGuideView } from './guide/guide-view';
import { GUIDE_LABELS } from './ui-labels';

interface SmartGuidePillProps {
  /** Shown in the same spot while the guide is closed (for example the screen's own hint). */
  fallback?: ReactNode;
}

/**
 * One hint for the stage in focus, with a 1-click quick-add, as a slim strip in the screen toolbar.
 * Built from the set and the transport snapshot only (never the audio frame bus), so it re-renders
 * when the advice changes. Closed twice, it stays hidden until "Show the guide" is picked.
 */
export function SmartGuidePill({ fallback = null }: SmartGuidePillProps) {
  const focusStageId = useFocusStageId();
  const view = usePatchStore(useShallow((s) => selectGuideView(s.doc, focusStageId)));
  const muted = useGuidePrefs((s) => isGuideMuted(s.dismissCount));
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);

  if (muted || view.key === dismissedKey) return <>{fallback}</>;

  return (
    <div className="smart-guide" role="status" aria-label={GUIDE_LABELS.region}>
      <span className="sg-tag">{GUIDE_LABELS.tag(view.stageLabel)}</span>
      <span className="sg-text" title={view.message}>
        {view.message}
      </span>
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
        onClick={() => {
          setDismissedKey(view.key);
          useGuidePrefs.getState().recordDismiss();
        }}
      >
        {GUIDE_LABELS.dismiss}
      </button>
    </div>
  );
}

export default SmartGuidePill;
