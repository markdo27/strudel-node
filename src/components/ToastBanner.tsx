import { useEffect } from 'react';
import { usePatchStore } from '../store/usePatchStore';

export const TOAST_DURATION_MS = 3600;

/** One readable message at a time (a rejected cable, a failed start), cleared after a few seconds. */
export function ToastBanner() {
  const toast = usePatchStore((s) => s.toast);

  useEffect(() => {
    if (!toast) return;
    const id = toast.id;
    const timer = window.setTimeout(() => {
      if (usePatchStore.getState().toast?.id === id) usePatchStore.getState().clearToast();
    }, TOAST_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [toast]);

  if (!toast) return null;
  return (
    <div className={`toast toast-${toast.kind}`} role={toast.kind === 'error' ? 'alert' : 'status'}>
      <span className="toast-text">{toast.text}</span>
      <button
        type="button"
        className="toast-close"
        aria-label="Dismiss message"
        onClick={() => usePatchStore.getState().clearToast()}
      >
        x
      </button>
    </div>
  );
}

export default ToastBanner;
