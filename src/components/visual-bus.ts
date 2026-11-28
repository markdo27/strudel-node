import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { LiveVisualFrame } from '../audio/live-engine';

/**
 * Tiny external store between the audio engine and the UI.
 * Frames arrive at ~60fps and go straight to ref/DOM listeners (no React state);
 * only the coarse transport snapshot (playing, stage changes) re-renders React.
 */

export interface TransportSnapshot {
  playing: boolean;
  starting: boolean;
  currentStageId: string | null;
  pendingStageId: string | null;
}

type FrameListener = (frame: LiveVisualFrame) => void;

const frameListeners = new Set<FrameListener>();
const snapshotListeners = new Set<() => void>();
let lastFrame: LiveVisualFrame | null = null;
let snapshot: TransportSnapshot = {
  playing: false,
  starting: false,
  currentStageId: null,
  pendingStageId: null,
};

function setSnapshot(next: TransportSnapshot): void {
  if (
    next.playing === snapshot.playing &&
    next.starting === snapshot.starting &&
    next.currentStageId === snapshot.currentStageId &&
    next.pendingStageId === snapshot.pendingStageId
  ) {
    return;
  }
  snapshot = next;
  for (const listener of snapshotListeners) listener();
}

export function publishFrame(frame: LiveVisualFrame): void {
  lastFrame = frame;
  for (const listener of frameListeners) listener(frame);
  setSnapshot({
    playing: frame.playing,
    starting: frame.playing ? false : snapshot.starting,
    currentStageId: frame.playing ? frame.currentStageId : null,
    pendingStageId: frame.playing ? frame.pendingStageId : null,
  });
}

export function setStarting(starting: boolean): void {
  setSnapshot({ ...snapshot, starting });
}

export function getLastFrame(): LiveVisualFrame | null {
  return lastFrame;
}

export function getTransportSnapshot(): TransportSnapshot {
  return snapshot;
}

export function subscribeFrame(listener: FrameListener): () => void {
  frameListeners.add(listener);
  return () => {
    frameListeners.delete(listener);
  };
}

function subscribeSnapshot(listener: () => void): () => void {
  snapshotListeners.add(listener);
  return () => {
    snapshotListeners.delete(listener);
  };
}

export function useTransportSnapshot(): TransportSnapshot {
  return useSyncExternalStore(subscribeSnapshot, getTransportSnapshot, getTransportSnapshot);
}

/** Run a callback on every audio frame without re-rendering. The latest callback is always used. */
export function useFrameListener(listener: FrameListener): void {
  const listenerRef = useRef(listener);
  listenerRef.current = listener;
  useEffect(() => {
    const unsubscribe = subscribeFrame((frame) => listenerRef.current(frame));
    const last = getLastFrame();
    if (last) listenerRef.current(last);
    return unsubscribe;
  }, []);
}
