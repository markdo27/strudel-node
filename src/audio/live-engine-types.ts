// SPDX-License-Identifier: AGPL-3.0-or-later

import type { PatchDocument, ScaleName } from '../model/schema';
import type { StrudelBundle } from './audio-boot';
import type { LiveContextState } from './context-state';
import type { MasterBus } from './master-bus';

export interface LiveVisualFrame {
  playing: boolean;
  currentStageId: string;
  pendingStageId: string | null;
  barInStage: number;
  stageBars: number;
  beatInBar: number;
  step16: number;
  stageProgress01: number;
  activeVoicePulses: Record<string, number>;
  /** Per-sound peak meter (0..1, decaying), from scheduled hit gain x velocity. A copy per frame. */
  levels?: Record<string, number>;
  masterLevels: { peakL: number; peakR: number; waveform: Float32Array };
}

export interface LiveStudioEngine {
  start(doc: PatchDocument): Promise<void>;
  stop(): void;
  isPlaying(): boolean;
  syncDocument(doc: PatchDocument): void;
  queueStage(stageId: string): void;
  setPlayMode(mode: 'loop' | 'flow'): void;
  previewPreset(
    presetId: string,
    bpm: number,
    rootNote: string,
    scale: ScaleName,
  ): Promise<void>;
  /** Stops a preset preview: notes still to come are dropped and the preview fades out. */
  stopPreview(): void;
  subscribeVisualFrame(cb: (frame: LiveVisualFrame) => void): () => void;
  subscribeError(cb: (message: string) => void): () => void;
  /** AudioContext state; a suspended or interrupted context is resumed while playing. */
  subscribeContextState(cb: (state: LiveContextState) => void): () => void;
  getMasterBus(): MasterBus | null;
  getAudioContext(): AudioContext | null;
  /** Live per-sound peak levels (0..1, decaying). The same object every call: read, do not keep. */
  getVoiceLevels(): Readonly<Record<string, number>>;
  dispose(): void;
}

export interface LiveStudioEngineOptions {
  /** Where the Strudel modules come from. Tests pass a gated loader. */
  loadModules?: () => Promise<StrudelBundle>;
}
