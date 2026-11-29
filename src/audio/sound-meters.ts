// SPDX-License-Identifier: AGPL-3.0-or-later

/** Stereo sample peaks at the sound bus, after mute/solo/ducking and before shared FX. */
const FFT_SIZE = 2048;
const RELEASE_SEC = 0.3;
const FLOOR = 0.0001;

interface MeterTap {
  source: AudioNode;
  splitter: ChannelSplitterNode;
  left: AnalyserNode;
  right: AnalyserNode;
  bufferL: Float32Array<ArrayBuffer>;
  bufferR: Float32Array<ArrayBuffer>;
}

export interface SoundMeters {
  attach(soundId: string, source: AudioNode): void;
  /** Reuses its record and PCM buffers. Values are linear sample peaks, 1 = 0 dBFS. */
  read(dt: number): Readonly<Record<string, number>>;
  readonly levels: Readonly<Record<string, number>>;
  reset(): void;
  clear(): void;
}

function samplePeak(buffer: Float32Array): number {
  let peak = 0;
  for (let i = 0; i < buffer.length; i += 1) {
    const value = Math.abs(buffer[i]);
    if (Number.isFinite(value) && value > peak) peak = value;
  }
  return peak;
}

/** Opt-in for live graphs only. The tap never joins the audible destination. */
export function createSoundMeters(ctx: BaseAudioContext): SoundMeters {
  const taps = new Map<string, MeterTap>();
  const levels: Record<string, number> = {};
  const releaseTap = (tap: MeterTap): void => {
    try { tap.source.disconnect(tap.splitter); } catch { /* Already disconnected by graph teardown. */ }
    tap.splitter.disconnect();
    tap.left.disconnect();
    tap.right.disconnect();
  };
  return {
    attach(soundId, source) {
      const previous = taps.get(soundId);
      if (previous) releaseTap(previous);
      const splitter = ctx.createChannelSplitter(2);
      const left = ctx.createAnalyser();
      const right = ctx.createAnalyser();
      left.fftSize = right.fftSize = FFT_SIZE;
      source.connect(splitter);
      splitter.connect(left, 0);
      splitter.connect(right, 1);
      taps.set(soundId, { source, splitter, left, right,
        bufferL: new Float32Array(FFT_SIZE), bufferR: new Float32Array(FFT_SIZE) });
      levels[soundId] = 0;
    },
    read(dt) {
      const keep = Math.exp(-Math.max(0, Number.isFinite(dt) ? dt : 0) / RELEASE_SEC);
      for (const [soundId, tap] of taps) {
        tap.left.getFloatTimeDomainData(tap.bufferL);
        tap.right.getFloatTimeDomainData(tap.bufferR);
        const peak = Math.max(samplePeak(tap.bufferL), samplePeak(tap.bufferR));
        const value = Math.max(peak, levels[soundId] * keep);
        levels[soundId] = value < FLOOR ? 0 : value;
      }
      return levels;
    },
    get levels() { return levels; },
    reset() { for (const id in levels) levels[id] = 0; },
    clear() {
      for (const tap of taps.values()) releaseTap(tap);
      taps.clear();
      for (const id in levels) delete levels[id];
    },
  };
}
