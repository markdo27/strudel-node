import { useState, useSyncExternalStore } from 'react';
import { NOTICE_LABELS as L } from './ui-labels';

/** Below this width the canvas gets too cramped to patch comfortably. */
export const DESKTOP_MIN_WIDTH = 1024;
const NARROW_QUERY = `(max-width: ${DESKTOP_MIN_WIDTH - 0.02}px)`;

function subscribe(onChange: () => void): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) return () => undefined;
  const query = window.matchMedia(NARROW_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

function isNarrow(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia(NARROW_QUERY).matches;
}

export function DesktopNotice() {
  const narrow = useSyncExternalStore(subscribe, isNarrow, () => false);
  const [dismissed, setDismissed] = useState(false);
  if (!narrow || dismissed) return null;
  return (
    <div className="desktop-notice" role="dialog" aria-modal="true" aria-labelledby="desktop-notice-title">
      <div className="desktop-notice-card">
        <span className="brand-dot" aria-hidden="true" />
        <h2 id="desktop-notice-title">{L.title}</h2>
        <p>{L.body(DESKTOP_MIN_WIDTH)}</p>
        <button type="button" className="btn" autoFocus onClick={() => setDismissed(true)}>
          {L.continue}
        </button>
      </div>
    </div>
  );
}

export default DesktopNotice;
