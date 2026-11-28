// Strudel/superdough owns one global audio context. Keep live gestures out until an
// offline render has restored that context, including the cleanup after Cancel.
export const OFFLINE_AUDIO_BUSY_MESSAGE = 'Audio is finishing an export. Try Play again shortly.';
let offlineOwner: symbol | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

export function isOfflineSessionBusy(): boolean { return offlineOwner !== null; }

export function subscribeOfflineSession(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Returns an idempotent release callback. The owner must call it in finally. */
export function acquireOfflineSession(): () => void {
  if (offlineOwner !== null) throw new Error('Another export is still finishing. Try again shortly.');
  const owner = Symbol('offline-audio');
  offlineOwner = owner;
  notify();
  return () => {
    if (offlineOwner === owner) {
      offlineOwner = null;
      notify();
    }
  };
}

export function assertLiveAudioAvailable(): void {
  if (isOfflineSessionBusy()) throw new Error(OFFLINE_AUDIO_BUSY_MESSAGE);
}
