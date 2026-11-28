import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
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

function DesktopPrompt({ onDismiss }: { onDismiss: () => void }) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement;
    const focusButton = () => buttonRef.current?.focus();
    focusButton();
    const containFocus = (event: FocusEvent) => {
      if (!modalRef.current?.contains(event.target as Node)) focusButton();
    };
    document.addEventListener('focusin', containFocus);
    return () => {
      document.removeEventListener('focusin', containFocus);
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);
  return (
    <div
      ref={modalRef}
      className="desktop-notice"
      role="dialog"
      aria-modal="true"
      aria-labelledby="desktop-notice-title"
      onKeyDown={(event) => {
        // The notice has one control. Keep Tab here and all other keys off the studio shortcuts.
        event.stopPropagation();
        if (event.key === 'Tab') {
          event.preventDefault();
          buttonRef.current?.focus();
        }
      }}
    >
      <div className="desktop-notice-card">
        <span className="brand-dot" aria-hidden="true" />
        <h2 id="desktop-notice-title">{L.title}</h2>
        <p>{L.body(DESKTOP_MIN_WIDTH)}</p>
        <button ref={buttonRef} type="button" className="btn" onClick={onDismiss}>
          {L.continue}
        </button>
      </div>
    </div>
  );
}

export function DesktopNotice() {
  const narrow = useSyncExternalStore(subscribe, isNarrow, () => false);
  const [dismissed, setDismissed] = useState(false);
  return narrow && !dismissed ? <DesktopPrompt onDismiss={() => setDismissed(true)} /> : null;
}

export default DesktopNotice;
