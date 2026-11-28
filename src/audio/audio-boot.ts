// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Audio start-up pieces that must respect the browser's autoplay rules:
 * - the AudioContext is created synchronously inside the user's click or keypress,
 * - the heavy Strudel modules can be fetched early, because importing them never
 *   creates or touches an AudioContext.
 */

export interface StrudelBundle {
  core: typeof import('@strudel/core');
  mini: typeof import('@strudel/mini');
  tonal: typeof import('@strudel/tonal');
  transpiler: typeof import('@strudel/transpiler');
  webaudio: typeof import('@strudel/webaudio');
}

const NO_WEBAUDIO_MESSAGE = 'WebAudio AudioContext is not available in this environment';

let sharedBundle: Promise<StrudelBundle> | null = null;

/** Imports the Strudel modules once. A failed load is forgotten so the next attempt retries. */
export function loadStrudelBundle(): Promise<StrudelBundle> {
  if (sharedBundle) return sharedBundle;
  const pending = Promise.all([
    import('@strudel/core'),
    import('@strudel/mini'),
    import('@strudel/tonal'),
    import('@strudel/transpiler'),
    import('@strudel/webaudio'),
  ]).then(([core, mini, tonal, transpiler, webaudio]) => ({ core, mini, tonal, transpiler, webaudio }));
  sharedBundle = pending;
  pending.catch(() => {
    if (sharedBundle === pending) sharedBundle = null;
  });
  return pending;
}

/**
 * Warms the module cache while the page is idle so Play starts faster.
 * Only imports code: it never creates, resumes or reads an AudioContext.
 * Resolves even when loading fails; Play loads again and reports the problem then.
 */
export function preloadAudioModules(): Promise<void> {
  return loadStrudelBundle().then(
    () => undefined,
    (error: unknown) => {
      console.warn('[strudel-node] sound modules could not preload; Play will try again', error);
    },
  );
}

/** Must run synchronously inside a user gesture (no await before it). */
export function createAudioContextNow(): AudioContext {
  const AudioCtxCtor =
    globalThis.AudioContext ??
    (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtxCtor) throw new Error(NO_WEBAUDIO_MESSAGE);
  return new AudioCtxCtor();
}
