// SPDX-License-Identifier: AGPL-3.0-or-later

import { createSoftClipStage } from './soft-clip';

/**
 * Fixed drive into the glue and limiter, on top of the Master volume. With the kick brought down
 * to sane levels the sum reached the limiter about 2 dB short of a club master.
 */
export const MASTER_DRIVE_DB = 4;

export interface MasterLevels {
  peakL: number;
  peakR: number;
  waveform: Float32Array;
}

export interface MasterBus {
  input: GainNode;
  output: AudioNode;
  analyser: AnalyserNode;
  setGain(gain: number, atTime?: number): void;
  readLevels(): MasterLevels;
  disconnect(): void;
}

function safeDisconnect(node: AudioNode | undefined | null): void {
  if (!node) return;
  try {
    node.disconnect();
  } catch {
    // Ignore already-disconnected nodes
  }
}

export function createMasterBus(
  ctx: BaseAudioContext,
  destination: AudioNode,
  options?: { enableAnalyser?: boolean },
): MasterBus {
  const enableAnalyser = options?.enableAnalyser ?? true;

  const input = ctx.createGain();
  input.gain.value = 1;
  try {
    input.channelCount = 2;
    input.channelCountMode = 'explicit';
  } catch {
    // Ignore read-only channelCount in minimal mocks
  }

  const drive = ctx.createGain();
  drive.gain.value = 10 ** (MASTER_DRIVE_DB / 20);

  const hpf = ctx.createBiquadFilter();
  hpf.type = 'highpass';
  hpf.frequency.value = 28;
  hpf.Q.value = 0.707;

  const glueCompressor = ctx.createDynamicsCompressor();
  glueCompressor.threshold.value = -8;
  glueCompressor.knee.value = 10;
  glueCompressor.ratio.value = 2;
  glueCompressor.attack.value = 0.008;
  glueCompressor.release.value = 0.14;

  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -1.2;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.001;
  limiter.release.value = 0.06;

  // The compressor limiter overshoots on fast transients (and adds its own make-up gain), so
  // a soft clipper with a brickwall clamp after it holds the true ceiling.
  const softClip = createSoftClipStage(ctx);

  input.connect(drive);
  drive.connect(hpf);
  hpf.connect(glueCompressor);
  glueCompressor.connect(limiter);
  limiter.connect(softClip.input);

  let analyser: AnalyserNode;
  let output: AudioNode;

  if (enableAnalyser) {
    analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    softClip.output.connect(analyser);
    analyser.connect(destination);
    output = analyser;
  } else {
    softClip.output.connect(destination);
    output = softClip.output;
    analyser = {
      fftSize: 256,
      frequencyBinCount: 128,
      getFloatTimeDomainData: (arr: Float32Array) => {
        arr.fill(0);
      },
      disconnect: () => undefined,
    } as unknown as AnalyserNode;
  }

  const waveformBuffer = new Float32Array(256);

  return {
    input,
    output,
    analyser,

    setGain(gain: number, atTime?: number): void {
      const safeGain = Number.isFinite(gain) ? Math.min(2, Math.max(0, gain)) : 1;
      const t = Number.isFinite(atTime) ? (atTime as number) : (ctx.currentTime || 0);
      input.gain.setTargetAtTime(safeGain, t, 0.02);
    },

    readLevels(): MasterLevels {
      if (!enableAnalyser) {
        waveformBuffer.fill(0);
        return { peakL: 0, peakR: 0, waveform: waveformBuffer };
      }

      analyser.getFloatTimeDomainData(waveformBuffer);
      let peak = 0;
      for (let i = 0; i < waveformBuffer.length; i++) {
        const abs = Math.abs(waveformBuffer[i]);
        if (abs > peak) {
          peak = abs;
        }
      }
      const clampedPeak = Number.isFinite(peak) ? peak : 0;
      return {
        peakL: clampedPeak,
        peakR: clampedPeak,
        waveform: waveformBuffer,
      };
    },

    disconnect(): void {
      safeDisconnect(input);
      safeDisconnect(drive);
      safeDisconnect(hpf);
      safeDisconnect(glueCompressor);
      safeDisconnect(limiter);
      softClip.disconnect();
      if (enableAnalyser) {
        safeDisconnect(analyser);
      }
    },
  };
}
