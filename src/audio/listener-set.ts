// SPDX-License-Identifier: AGPL-3.0-or-later

/** A set of callbacks. A listener that throws never stops the others or the caller. */
export interface ListenerSet<T> {
  emit(value: T): void;
  /** Adds a listener; the returned function removes it. */
  subscribe(cb: (value: T) => void): () => void;
  clear(): void;
}

export function createListenerSet<T>(): ListenerSet<T> {
  const listeners = new Set<(value: T) => void>();
  return {
    emit(value) {
      for (const cb of listeners) {
        try {
          cb(value);
        } catch {
          // Ignore listener errors
        }
      }
    },
    subscribe(cb) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    clear() {
      listeners.clear();
    },
  };
}
