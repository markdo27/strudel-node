import { liveEngine } from '../audio/live-engine';
import { usePatchStore } from '../store/usePatchStore';
import { getTransportSnapshot, setStarting } from './visual-bus';

const START_FAILED_MESSAGE = 'Sound could not start. Click Play again, or check that this tab is allowed to play audio.';

let startToken = 0;

/**
 * Play/Stop. Must only be called from a user gesture (Play click or Space keydown)
 * so the browser lets the AudioContext start.
 */
export async function togglePlayback(): Promise<void> {
  const snapshot = getTransportSnapshot();
  if (snapshot.playing || snapshot.starting || liveEngine.isPlaying()) {
    startToken += 1;
    liveEngine.stop();
    setStarting(false);
    return;
  }

  const token = ++startToken;
  setStarting(true);
  try {
    await liveEngine.start(usePatchStore.getState().doc);
    // Edits made while the sample banks were loading must reach the engine too.
    if (token === startToken && liveEngine.isPlaying()) {
      liveEngine.syncDocument(usePatchStore.getState().doc);
    }
  } catch (error) {
    console.error('[strudel-node] audio start failed', error);
    if (token === startToken) {
      usePatchStore.getState().showToast('error', START_FAILED_MESSAGE);
    }
  } finally {
    if (token === startToken) setStarting(false);
  }
}
