import { useSyncExternalStore } from 'react';
import { liveEngine } from '../../audio/live-engine';
import { createLiveWavRecorder } from '../../audio/live-recorder';
import { subscribeFrame } from '../visual-bus';
import { EXPORT_LABELS as L } from '../ui-labels';

interface RecordingSnapshot {
  recording: boolean;
  elapsedSeconds: number;
  take: Blob | null;
  takeSeconds: number;
  error: string;
}

const emptySnapshot = (): RecordingSnapshot => ({ recording: false, elapsedSeconds: 0, take: null, takeSeconds: 0, error: '' });
let snapshot = emptySnapshot();
const listeners = new Set<() => void>();
let recorder = createLiveWavRecorder();
let startedAt = 0;
let sampleRate = 48000;
let timer: ReturnType<typeof setInterval> | null = null;

function update(change: Partial<RecordingSnapshot>): void {
  snapshot = { ...snapshot, ...change };
  for (const listener of listeners) listener();
}

export function startRecording(): void {
  if (snapshot.recording) return;
  if (!liveEngine.isPlaying()) { update({ error: L.pressPlay }); return; }
  const context = liveEngine.getAudioContext();
  const master = liveEngine.getMasterBus();
  if (!context || !master) { update({ error: L.pressPlay }); return; }
  try {
    recorder.start(context, master.output);
    sampleRate = context.sampleRate;
    startedAt = Date.now();
    update({ recording: true, elapsedSeconds: 0, error: '' });
    timer = setInterval(() => update({ elapsedSeconds: (Date.now() - startedAt) / 1000 }), 250);
  } catch (error) {
    update({ error: error instanceof Error ? error.message : L.failed });
  }
}

export function stopRecording(): void {
  if (!snapshot.recording) return;
  if (timer !== null) clearInterval(timer);
  timer = null;
  try {
    const take = recorder.stop();
    const seconds = take ? Math.max(0, take.size - 44) / (4 * sampleRate) : 0;
    update({ recording: false, take: seconds > 0 ? take : null, takeSeconds: seconds, error: seconds > 0 ? '' : L.emptyTake });
  } catch (error) {
    update({ recording: false, error: error instanceof Error ? error.message : L.failed });
  }
}

// A take survives closing the dialog; stopping playback finalizes it automatically.
subscribeFrame((frame) => { if (!frame.playing && snapshot.recording) stopRecording(); });

export function useRecordingSnapshot(): RecordingSnapshot {
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => snapshot, () => snapshot);
}

export function formatTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function resetRecordingForTests(): void {
  if (timer !== null) clearInterval(timer);
  timer = null;
  if (recorder.isRecording()) recorder.stop();
  recorder = createLiveWavRecorder();
  snapshot = emptySnapshot();
}
