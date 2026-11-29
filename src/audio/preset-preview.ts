// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Preset previews from the drawer: one cycle of a sound on its own orbit, straight to the
 * preview gate. While the song plays, the preview lands on the song's next beat.
 */

import type { StrudelHap, StrudelPattern } from '@strudel/core';
import { compileSoundVoice } from '../compiler/voice-builders';
import type { ScaleName, SoundNode } from '../model/schema';
import { getPresetById } from '../presets/sound-presets';
import type { StrudelBundle } from './audio-boot';
import { assertLiveAudioAvailable } from './audio-session';
import { clampBpm, errorText, PREVIEW_ORBIT_ID } from './engine-helpers';
import {
  alignPreviewToSong,
  MIN_PREVIEW_LEAD_SEC,
  previewState,
  scheduleAhead,
  type SongClockLike,
  type TimedEvent,
} from './preview-state';

export interface PresetPreviewHost {
  readonly ctx: AudioContext | null;
  readonly masterBus: unknown;
  readonly previewGate: GainNode | null;
  openContextInGesture(): Promise<void>;
  ensureAudioReady(resumed: Promise<void>): Promise<StrudelBundle>;
  bindSuperdough(bundle: StrudelBundle): void;
}

export interface PresetPreviewDeps {
  host: PresetPreviewHost;
  isDisposed(): boolean;
  /** The song clock while the song plays, else null. */
  songClock(): SongClockLike | null;
  emitError(message: string): void;
}

export interface PresetPreviewer {
  preview(presetId: string, bpm: number, rootNote: string, scale: ScaleName): Promise<void>;
  stop(): void;
  /** Drops the notes still to come, without the fade (on dispose). */
  cancelNotes(): void;
}

/** The preset's voice code at this tempo and key, or null for a preset that is not a sound. */
function previewVoiceCode(presetId: string, bpm: number, rootNote: string, scale: ScaleName): string | null {
  const preset = getPresetById(presetId);
  if (!preset || preset.kind !== 'sound') return null;
  const previewNode = {
    id: '__preview__',
    kind: 'sound',
    soundType: preset.soundType,
    role: preset.role,
    label: preset.name,
    presetId: preset.id,
    orbitId: PREVIEW_ORBIT_ID,
    position: { x: 0, y: 0 },
    expanded: false,
    muted: false,
    solo: false,
    params: structuredClone(preset.params),
  } as SoundNode;
  return compileSoundVoice(
    previewNode,
    { name: 'Preset Preview', bpm, rootNote, scale, swing: 0, autoSidechain: false },
    { stageBars: 4 },
  );
}

/** Silences the gate now and opens it again just before the first note. */
function rearmGate(gate: GainNode, now: number, startAt: number): void {
  const currentGain = gate.gain.value;
  gate.gain.cancelScheduledValues(now);
  gate.gain.setValueAtTime(currentGain, now);
  gate.gain.linearRampToValueAtTime(0, now + 0.01);
  gate.gain.setValueAtTime(1, startAt - 0.005);
}

const onsetOf = (hap: StrudelHap): number => hap.whole?.begin.valueOf() ?? hap.part.begin.valueOf();

/** One cycle of the pattern from `fromCycle`, each note timed from `startAt`. */
function previewEvents(
  bundle: StrudelBundle,
  pattern: StrudelPattern,
  audio: AudioContext,
  fromCycle: number,
  startAt: number,
  cps: number,
): TimedEvent[] {
  const haps = pattern
    .queryArc(fromCycle, fromCycle + 1, { _cps: cps })
    .filter((h) => h.hasOnset())
    .sort((a, b) => onsetOf(a) - onsetOf(b));

  return haps.map((hap) => {
    const t = startAt + (onsetOf(hap) - fromCycle) / cps;
    const hapDurSec = Math.max(0.01, Number(hap.duration) / cps);
    const fire = (): void => {
      try {
        const maybePromise = bundle.webaudio.webaudioOutput(
          hap,
          Math.max(0, t - audio.currentTime),
          hapDurSec,
          cps,
          t,
        );
        if (maybePromise && typeof (maybePromise as Promise<unknown>).catch === 'function') {
          (maybePromise as Promise<unknown>).catch(() => undefined);
        }
      } catch {
        // Non-fatal preview error
      }
    };
    return { at: t, fire };
  });
}

export function createPresetPreviewer(deps: PresetPreviewDeps): PresetPreviewer {
  const { host } = deps;
  let previewRun = 0;
  let cancelPreviewNotes: () => void = () => undefined;

  const evaluate = async (bundle: StrudelBundle, code: string): Promise<StrudelPattern | null> => {
    try {
      const res = await bundle.core.evaluate(code, bundle.transpiler.transpiler);
      return bundle.core.isPattern(res.pattern) ? res.pattern : null;
    } catch (err) {
      deps.emitError(errorText(err));
      return null;
    }
  };

  return {
    async preview(presetId, bpm, rootNote, scale) {
      if (deps.isDisposed()) return;
      const run = ++previewRun;
      assertLiveAudioAvailable();
      const preset = getPresetById(presetId);
      if (!preset || preset.kind !== 'sound') return;

      // No await before this line: the context must be created inside the user's gesture.
      const resumed = host.openContextInGesture();
      const bundle = await host.ensureAudioReady(resumed);
      assertLiveAudioAvailable();
      if (deps.isDisposed() || !host.ctx || !host.masterBus) return;
      host.bindSuperdough(bundle);

      const safeBpm = clampBpm(bpm);
      const cps = safeBpm / 60 / 4;
      const voiceCode = previewVoiceCode(presetId, safeBpm, rootNote, scale);
      if (voiceCode === null || voiceCode === 'silence') return;

      const pattern = await evaluate(bundle, voiceCode);
      if (!pattern || deps.isDisposed() || !host.ctx || run !== previewRun) return;
      assertLiveAudioAvailable();

      const audio = host.ctx;
      const now = audio.currentTime;
      // While the song plays, the preview lands on its next beat, in step with the bar.
      const clock = deps.songClock();
      const sync = clock ? alignPreviewToSong(clock, cps, now) : null;
      const fromCycle = sync?.fromCycle ?? 0;
      const startAt = now + (sync?.leadSec ?? MIN_PREVIEW_LEAD_SEC);

      if (host.previewGate) rearmGate(host.previewGate, now, startAt);

      const events = previewEvents(bundle, pattern, audio, fromCycle, startAt, cps);
      cancelPreviewNotes();
      cancelPreviewNotes = scheduleAhead(events, () => audio.currentTime);
      previewState.scheduled(startAt - now + 1 / cps);
    },

    stop() {
      previewRun += 1;
      cancelPreviewNotes();
      cancelPreviewNotes = () => undefined;
      previewState.end();
      const { ctx, previewGate } = host;
      if (!ctx || !previewGate) return;
      const now = ctx.currentTime;
      previewGate.gain.cancelScheduledValues(now);
      previewGate.gain.setValueAtTime(previewGate.gain.value, now);
      previewGate.gain.linearRampToValueAtTime(0, now + 0.03);
    },

    cancelNotes() {
      cancelPreviewNotes();
    },
  };
}
