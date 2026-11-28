// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Two loops for live playback. The audio loop (setInterval, 25 ms by default) advances the
 * Stage sequencer against the AudioContext clock, so Stage changes, gates and pre-arming keep
 * happening in a background tab where requestAnimationFrame stops firing. The visual loop
 * (requestAnimationFrame, or a timeout when there is none) only paints: meters and frames.
 */

export const AUDIO_TICK_MS = 25;
const VISUAL_FALLBACK_MS = 16;

export interface TransportClockOptions {
  onAudioTick: () => void;
  onVisualFrame: () => void;
  audioIntervalMs?: number;
  visualFallbackMs?: number;
}

export interface TransportClock {
  start(): void;
  stop(): void;
  isRunning(): boolean;
}

export function createTransportClock(options: TransportClockOptions): TransportClock {
  const audioMs = options.audioIntervalMs ?? AUDIO_TICK_MS;
  const fallbackMs = options.visualFallbackMs ?? VISUAL_FALLBACK_MS;
  let running = false;
  let audioTimer: ReturnType<typeof setInterval> | null = null;
  let visualId: number | ReturnType<typeof setTimeout> | null = null;
  let visualUsesTimeout = false;

  const cancelVisual = (): void => {
    if (visualId === null) return;
    if (visualUsesTimeout) clearTimeout(visualId as ReturnType<typeof setTimeout>);
    else if (typeof globalThis.cancelAnimationFrame === 'function') globalThis.cancelAnimationFrame(visualId as number);
    visualId = null;
  };

  const scheduleVisual = (): void => {
    if (!running) return;
    const onFrame = (): void => {
      visualId = null;
      if (!running) return;
      options.onVisualFrame();
      scheduleVisual();
    };
    visualUsesTimeout = typeof globalThis.requestAnimationFrame !== 'function';
    visualId = visualUsesTimeout ? setTimeout(onFrame, fallbackMs) : globalThis.requestAnimationFrame(onFrame);
  };

  return {
    start(): void {
      if (running) return;
      running = true;
      audioTimer = setInterval(() => {
        if (running) options.onAudioTick();
      }, audioMs);
      scheduleVisual();
    },
    stop(): void {
      running = false;
      if (audioTimer !== null) clearInterval(audioTimer);
      audioTimer = null;
      cancelVisual();
    },
    isRunning(): boolean {
      return running;
    },
  };
}
