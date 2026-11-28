import { useEffect, useState } from 'react';
import type { LiveContextState } from '../audio/context-state';
import { liveEngine } from '../audio/live-engine';

/**
 * The browser can pause the sound on its own (another app took the audio, a tab slept). The
 * set still thinks it plays, so the transport must say so instead of showing STOP.
 */
export function isPausedState(state: LiveContextState): boolean {
  return state === 'suspended' || state === 'interrupted';
}

/** True while the set is meant to play but the browser holds the sound. */
export function audioPausedWhilePlaying(playing: boolean, state: LiveContextState): boolean {
  return playing && isPausedState(state);
}

export function useAudioContextState(): LiveContextState {
  const [state, setState] = useState<LiveContextState>('none');
  useEffect(() => liveEngine.subscribeContextState(setState), []);
  return state;
}

/** Asks the browser to let the sound go on. Must run inside a click or key press. */
export async function resumeAudio(): Promise<boolean> {
  const ctx = liveEngine.getAudioContext();
  if (!ctx) return false;
  try {
    await ctx.resume();
    return ctx.state === 'running';
  } catch {
    return false;
  }
}

export function isAudioPausedNow(playing: boolean): boolean {
  const ctx = liveEngine.getAudioContext();
  return !!ctx && audioPausedWhilePlaying(playing, ctx.state as LiveContextState);
}
