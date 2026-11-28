// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Watches the live AudioContext. Browsers suspend or interrupt it on their own: a phone call,
 * Bluetooth headphones dropping, Safari putting a background tab to sleep. When that happens
 * while the set is meant to be playing, try to resume it, and again when the tab comes back to
 * the front. Every state change goes to subscribers, so the UI can ask for a tap when the
 * browser refuses to resume without one.
 */

/** 'none' before the first context; 'interrupted' is Safari's state for a system interruption. */
export type LiveContextState = 'none' | 'suspended' | 'running' | 'interrupted' | 'closed';

export interface ContextStateWatcher {
  /** Watch this context instead of the previous one. */
  attach(ctx: AudioContext | null): void;
  subscribe(cb: (state: LiveContextState) => void): () => void;
  getState(): LiveContextState;
  dispose(): void;
}

export interface ContextStateWatcherOptions {
  /** True while the engine wants sound (playing). Only then is a resume attempted. */
  shouldRun(): boolean;
  /** Called when a resume attempt is refused, with the browser's reason. */
  onResumeFailed?(message: string): void;
  /** The page document; omitted outside a browser. */
  doc?: Document;
}

const readState = (ctx: AudioContext | null): LiveContextState => {
  if (!ctx) return 'none';
  const state = ctx.state as string;
  return state === 'running' || state === 'suspended' || state === 'closed' || state === 'interrupted'
    ? state
    : 'suspended';
};

export function createContextStateWatcher(options: ContextStateWatcherOptions): ContextStateWatcher {
  const doc = options.doc ?? (typeof document !== 'undefined' ? document : undefined);
  const listeners = new Set<(state: LiveContextState) => void>();
  let ctx: AudioContext | null = null;
  let lastState: LiveContextState = 'none';

  const emit = (): void => {
    const state = readState(ctx);
    if (state === lastState) return;
    lastState = state;
    for (const cb of listeners) {
      try {
        cb(state);
      } catch {
        // A broken subscriber must not stop the others.
      }
    }
  };

  const tryResume = (): void => {
    const target = ctx;
    if (!target || typeof target.resume !== 'function') return;
    const state = readState(target);
    if (state === 'running' || state === 'closed' || !options.shouldRun()) return;
    if (doc && doc.visibilityState === 'hidden') return;
    target.resume().then(emit, (err: unknown) => {
      emit();
      options.onResumeFailed?.(err instanceof Error ? err.message : String(err));
    });
  };

  const onStateChange = (): void => {
    emit();
    tryResume();
  };

  const onVisibility = (): void => {
    if (doc?.visibilityState === 'visible') tryResume();
  };

  doc?.addEventListener('visibilitychange', onVisibility);

  return {
    attach(next) {
      if (next === ctx) return;
      ctx?.removeEventListener?.('statechange', onStateChange);
      ctx = next;
      ctx?.addEventListener?.('statechange', onStateChange);
      emit();
    },
    subscribe(cb) {
      listeners.add(cb);
      cb(readState(ctx));
      return () => {
        listeners.delete(cb);
      };
    },
    getState() {
      return readState(ctx);
    },
    dispose() {
      ctx?.removeEventListener?.('statechange', onStateChange);
      ctx = null;
      doc?.removeEventListener('visibilitychange', onVisibility);
      listeners.clear();
    },
  };
}
