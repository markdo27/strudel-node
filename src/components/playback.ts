import { liveEngine } from '../audio/live-engine';
import { isAudioPausedNow, resumeAudio } from './audio-paused';
import { usePatchStore } from '../store/usePatchStore';
import { getTransportSnapshot, setStarting } from './visual-bus';

const START_FAILED_MESSAGE = 'Sound could not start. Click Play again, or check that this tab is allowed to play audio.';
const RESUME_FAILED_MESSAGE = 'The browser is still holding the sound. Click PLAY again, or check that this tab may play audio.';

let startToken = 0;
/** What the user asked for last. A start that finishes after Stop must not keep playing. */
let wantPlaying = false;

/**
 * Play/Stop. Must only be called from a user gesture (Play click or Space keydown)
 * so the browser lets the AudioContext start.
 */
export async function togglePlayback(): Promise<void> {
  const snapshot = getTransportSnapshot();
  // The browser paused the sound while the set plays: the press means "go on", not "stop".
  if (snapshot.playing && isAudioPausedNow(true)) {
    const resumed = await resumeAudio();
    if (!resumed) usePatchStore.getState().showToast('warn', RESUME_FAILED_MESSAGE);
    return;
  }
  if (snapshot.playing || snapshot.starting || liveEngine.isPlaying()) {
    startToken += 1;
    wantPlaying = false;
    liveEngine.stop();
    setStarting(false);
    return;
  }

  const token = ++startToken;
  wantPlaying = true;
  setStarting(true);
  try {
    await liveEngine.start(usePatchStore.getState().doc);
    if (token !== startToken) {
      // Stop was pressed while the sound was loading: make sure nothing is left playing.
      if (!wantPlaying && liveEngine.isPlaying()) liveEngine.stop();
      return;
    }
    // Edits made while the sample banks were loading must reach the engine too.
    if (liveEngine.isPlaying()) liveEngine.syncDocument(usePatchStore.getState().doc);
  } catch (error) {
    console.error('[strudel-node] audio start failed', error);
    if (token === startToken) {
      usePatchStore.getState().showToast('error', START_FAILED_MESSAGE);
    }
  } finally {
    if (token === startToken) setStarting(false);
  }
}
