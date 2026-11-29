import { loadStrudelBundle, type StrudelBundle } from '../../audio/audio-boot';
import { codeOverrides, normalizeOverrideCode, overrideExpression } from '../../audio/code-override';
import { liveEngine } from '../../audio/live-engine';
import { togglePlayback } from '../playback';
import { launchPart } from '../tracks/launch-part';
import { getTransportSnapshot } from '../visual-bus';
import { CODE_LABELS as L } from './code-labels';

export type RunResult = { ok: true } | { ok: false; error: string };

/** The Strudel functions (s, note, stack...) exist once the engine has set up its scope. */
function scopeReady(bundle: StrudelBundle): boolean {
  return Object.keys(bundle.core.strudelScope).length > 0;
}

function messageOf(err: unknown): string {
  if (err instanceof SyntaxError) return L.oneExpression;
  return err instanceof Error && err.message ? err.message : String(err);
}

/** Evaluate the code the way the engine will, without playing it. */
export async function checkCustomCode(bundle: StrudelBundle, code: string): Promise<RunResult> {
  if (!normalizeOverrideCode(code)) return { ok: false, error: L.emptyError };
  try {
    const result = await bundle.core.evaluate(overrideExpression(code), bundle.transpiler.transpiler);
    return bundle.core.isPattern(result.pattern) ? { ok: true } : { ok: false, error: L.notPattern };
  } catch (err) {
    return { ok: false, error: messageOf(err) };
  }
}

function isPlaying(): boolean {
  const snapshot = getTransportSnapshot();
  return snapshot.playing || snapshot.starting || liveEngine.isPlaying();
}

/** Start playback from a Run press; true once the engine plays. */
async function startPlaying(): Promise<boolean> {
  await togglePlayback();
  return liveEngine.isPlaying();
}

/** Move the song to the part being edited, so Run plays what you just wrote. */
function ensurePartPlays(stageId: string): void {
  const snapshot = getTransportSnapshot();
  const heard = snapshot.pendingStageId ?? snapshot.currentStageId;
  if (heard !== stageId) launchPart(stageId);
}

/**
 * Run edited code for one part. A bad pattern leaves everything as it was (the last good
 * pattern keeps playing) and comes back as an error to show next to the editor.
 * Stopped: with the Strudel scope ready the code is checked first and plays from the start;
 * before the very first Play, playback starts on the nodes and the code takes over at the next edit step.
 */
export async function runCustomCode(stageId: string, code: string): Promise<RunResult> {
  let bundle: StrudelBundle;
  try {
    bundle = await loadStrudelBundle();
  } catch (err) {
    return { ok: false, error: messageOf(err) };
  }
  const wasPlaying = isPlaying();
  if (!wasPlaying && !scopeReady(bundle)) {
    const started = await startPlaying();
    if (!started || !scopeReady(bundle)) return { ok: false, error: L.needsPlay };
  }
  const checked = await checkCustomCode(bundle, code);
  if (!checked.ok) return checked;
  codeOverrides.set(stageId, code);
  if (!isPlaying()) {
    launchPart(stageId);
    await startPlaying();
    return { ok: true };
  }
  ensurePartPlays(stageId);
  return { ok: true };
}

/** Play the part from its nodes again. */
export function backToNodes(stageId: string): void {
  codeOverrides.clear(stageId);
}
