// SPDX-License-Identifier: AGPL-3.0-or-later

import type {
  DriveChopFxParams,
  FilterFxParams,
  FilterRiserFxParams,
  FxNode,
  FxNodeType,
  HallSpaceFxParams,
  PatchDocument,
  RumbleFxParams,
  SoundNode,
  StageNode,
  TapeDelayFxParams,
} from '../model/schema';
import type { TopologyAnalysis } from '../model/topology';

export interface FxGraphOptions {
  bakeSidechain?: boolean;
}

export interface FxAudioGraph {
  readonly ctx: BaseAudioContext;
  syncTopology(doc: PatchDocument, topology: TopologyAnalysis): void;
  getOrbitInput(orbitId: number): GainNode;
  updateFxParam(fxNodeId: string, params: FxNode['params'], bpm: number, atTime?: number): void;
  updateSoundParams(node: SoundNode, atTime?: number): void;
  setActiveStageGate(stageId: string, atTime?: number): void;
  updateStageProgress(stageId: string, progress01: number, atTime?: number): void;
  scheduleChopGate(startTime: number, durationSec: number, bpm: number): void;
  triggerSidechain(atTime: number, bpm: number, depthOverride?: number): void;
  scheduleOfflineAutomation(
    doc: PatchDocument,
    topology: TopologyAnalysis,
    bpm: number,
    kickOnsetTimesSec: readonly number[],
  ): void;
  dispose(): void;
}

const MIN_FREQ_HZ = 20;
const MAX_FREQ_HZ = 20000;
const STAGE_CROSSFADE_SEC = 0.008;

/** One scheduled Stage Gate crossfade: hold `from` until `at`, then ramp to `to` over STAGE_CROSSFADE_SEC. */
interface GateRamp {
  readonly at: number;
  readonly from: number;
  readonly to: number;
}

const holdRamp = (value: number): GateRamp => ({ at: -Infinity, from: value, to: value });

const rampValueAt = (ramp: GateRamp, t: number): number => {
  if (t <= ramp.at) return ramp.from;
  if (t >= ramp.at + STAGE_CROSSFADE_SEC) return ramp.to;
  return ramp.from + (ramp.to - ramp.from) * ((t - ramp.at) / STAGE_CROSSFADE_SEC);
};

/**
 * The ramp that survives `cancelScheduledValues(t)` and decides the value from t on:
 * the latest one starting strictly before t.
 */
const rampGoverningAt = (ramps: readonly GateRamp[], t: number): GateRamp | undefined =>
  ramps.filter((r) => r.at < t).at(-1);
const PARAM_SMOOTH_SEC = 0.02;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function clamp01(value: number): number {
  if (Number.isNaN(value)) return 0;
  if (!Number.isFinite(value)) return value > 0 ? 1 : 0;
  return Math.min(1, Math.max(0, value));
}

function clampFreq(hz: number, fallback: number): number {
  if (!Number.isFinite(hz) || hz <= 0) return fallback;
  return Math.min(MAX_FREQ_HZ, Math.max(MIN_FREQ_HZ, hz));
}

function createStereoGain(ctx: BaseAudioContext, initialGain = 1): GainNode {
  const node = ctx.createGain();
  node.gain.value = initialGain;
  try {
    node.channelCount = 2;
    node.channelCountMode = 'explicit';
  } catch {
    // Ignore read-only channelCount in minimal mocks
  }
  return node;
}

function safeDisconnect(node: AudioNode | undefined | null): void {
  if (!node) return;
  try {
    node.disconnect();
  } catch {
    // Ignore already-disconnected nodes
  }
}

function safeStopSource(node: AudioScheduledSourceNode | undefined | null): void {
  if (!node) return;
  try {
    node.stop();
  } catch {
    // Ignore already-stopped sources
  }
}

function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function computeRiserCurveProgress(
  shape: 'openUp' | 'closeDown' | 'tensionRise',
  progress01: number,
): number {
  const p = clamp01(progress01);
  if (shape === 'closeDown') {
    return 1 - p;
  }
  if (shape === 'tensionRise') {
    if (p <= 0.75) {
      return 0.3 * (p / 0.75);
    }
    const u = (p - 0.75) / 0.25;
    return 0.3 + 0.7 * (0.143 * u + 0.857 * u * u);
  }
  return p;
}

export function computeRiserFrequency(
  shape: 'openUp' | 'closeDown' | 'tensionRise',
  startHz: number,
  endHz: number,
  progress01: number,
): number {
  const safeStart = clampFreq(startHz, 180);
  const safeEnd = clampFreq(endHz, 11000);
  const p = clamp01(progress01);

  if (shape === 'closeDown') {
    return clampFreq(safeEnd * Math.pow(safeStart / safeEnd, p), safeStart);
  }
  const curved = computeRiserCurveProgress(shape, p);
  return clampFreq(safeStart * Math.pow(safeEnd / safeStart, curved), safeStart);
}

export function computeAutoSendDryGain(
  fxType: FxNodeType,
  dryPass: boolean,
  isAutoSend: boolean,
): number {
  if (fxType === 'filter' || fxType === 'filterRiser') {
    return 0;
  }
  if (isAutoSend && (fxType === 'hallSpace' || fxType === 'tapeDelay' || fxType === 'rumble')) {
    return 0;
  }
  if (fxType === 'rumble') {
    return dryPass ? 1 : 0;
  }
  return isAutoSend ? 0 : 1;
}

export function computeSidechainCurve(
  bpm: number,
  depth: number,
): { minGain: number; attackSec: number; releaseSec: number } {
  const safeBpm = Number.isFinite(bpm) ? Math.min(220, Math.max(60, bpm)) : 132;
  const safeDepth = clamp01(depth);
  const quarterSec = 60 / safeBpm;
  const minGain = Math.max(0.01, 1 - safeDepth);
  const attackSec = 0.006;
  const releaseSec = quarterSec * 0.65;
  return { minGain, attackSec, releaseSec };
}

function buildWhiteNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const sampleRate = ctx.sampleRate || 48000;
  const length = Math.max(256, Math.floor(sampleRate * 2));
  const buffer = ctx.createBuffer(2, length, sampleRate);
  const rand = createMulberry32(0x4e4f4953);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      data[i] = rand() * 2 - 1;
    }
  }
  return buffer;
}

function buildRumbleImpulseBuffer(ctx: BaseAudioContext, roomSize: number): AudioBuffer {
  const sampleRate = ctx.sampleRate || 48000;
  const durationSec = 0.25 + clamp01(roomSize) * 0.85;
  const length = Math.max(256, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(2, length, sampleRate);
  const rand = createMulberry32(0x52554d42);
  const attackSamples = Math.max(1, Math.floor(sampleRate * 0.02));

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      const env = i < attackSamples ? i / attackSamples : Math.exp((-5.2 * (i - attackSamples)) / length);
      data[i] = (rand() * 2 - 1) * env * 0.35;
    }
  }
  return buffer;
}

function buildHallImpulseBuffer(ctx: BaseAudioContext, size: number): AudioBuffer {
  const sampleRate = ctx.sampleRate || 48000;
  const durationSec = 0.6 + clamp01(size) * 3.4;
  const length = Math.max(512, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(2, length, sampleRate);
  const rand = createMulberry32(0x48414c4c);
  const preDelaySamples = Math.max(1, Math.floor(sampleRate * 0.012));

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = preDelaySamples; i < length; i++) {
      const decay = Math.exp((-6.0 * (i - preDelaySamples)) / (length - preDelaySamples));
      const fadeIn = Math.min(1, (i - preDelaySamples) / Math.max(1, sampleRate * 0.015));
      data[i] = (rand() * 2 - 1) * decay * fadeIn * 0.25;
    }
  }
  return buffer;
}

function buildTanhCurve(grit: number): Float32Array<ArrayBuffer> {
  const samples = 1024;
  const curve = new Float32Array(samples);
  const k = 1 + clamp01(grit) * 24;
  const norm = Math.tanh(k) || 1;
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    curve[i] = Math.tanh(x * k) / norm;
  }
  return curve;
}

function syncFractionToSeconds(sync: TapeDelayFxParams['sync'], bpm: number): number {
  const safeBpm = Number.isFinite(bpm) ? Math.min(240, Math.max(40, bpm)) : 132;
  const barSec = (60 / safeBpm) * 4;
  const ratio =
    sync === '3/16'
      ? 3 / 16
      : sync === '1/8'
        ? 1 / 8
        : sync === '1/4'
          ? 1 / 4
          : 3 / 8;
  return clamp(barSec * ratio, 0.01, 4.0);
}

interface SoundBusEntry {
  node: SoundNode;
  isAudible: boolean;
  duckerGain: GainNode;
  muteGain: GainNode;
  output: GainNode;
}

interface FxInstance {
  readonly id: string;
  readonly fxType: FxNodeType;
  readonly input: GainNode;
  readonly wetOut: GainNode;
  readonly inlineDryOut: GainNode | null;
  readonly combinedOut: GainNode;
  bypassed: boolean;
  isAutoSendGlobal: boolean;
  params: FxNode['params'];
  updateParams(params: FxNode['params'], bypassed: boolean, bpm: number, atTime?: number): void;
  updateProgress?(progress01: number, atTime: number, immediate?: boolean): void;
  scheduleRiserAutomation?(startSec: number, durationSec: number, steps: number): void;
  scheduleChop?(startTime: number, durationSec: number, bpm: number): void;
  triggerSidechainDuck?(atTime: number, bpm: number, depthOverride?: number): void;
  dispose(): void;
}

function createFilterFxInstance(
  ctx: BaseAudioContext,
  node: FxNode & { fxType: 'filter' },
  bpm: number,
): FxInstance {
  const input = createStereoGain(ctx, 1);
  const filter = ctx.createBiquadFilter();
  const processedGain = createStereoGain(ctx, node.bypassed ? 0 : 1);
  const bypassGain = createStereoGain(ctx, node.bypassed ? 1 : 0);
  const output = createStereoGain(ctx, 1);
  const lfoOsc = ctx.createOscillator();
  const lfoGain = ctx.createGain();

  lfoOsc.type = 'sine';
  input.connect(filter);
  filter.connect(processedGain);
  processedGain.connect(output);
  input.connect(bypassGain);
  bypassGain.connect(output);

  lfoOsc.connect(lfoGain);
  lfoGain.connect(filter.frequency);
  lfoOsc.start(0);

  let currentParams: FilterFxParams = { ...node.params };
  let currentBypassed = node.bypassed;

  const applyParams = (
    next: FilterFxParams,
    bypassed: boolean,
    nextBpm: number,
    atTime: number | undefined,
    immediate: boolean,
  ): void => {
    currentParams = { ...next };
    currentBypassed = bypassed;

    const mode =
      next.mode === 'highpass' || next.mode === 'bandpass' ? next.mode : 'lowpass';
    filter.type = mode;

    const tone = clamp01(next.tone);
    const resonance = clamp01(next.resonance);
    const autoMove = clamp01(next.autoMove);
    const safeBpm = Number.isFinite(nextBpm) ? Math.min(240, Math.max(40, nextBpm)) : 132;

    const freq =
      mode === 'highpass'
        ? 25 * Math.pow(6000 / 25, tone)
        : mode === 'bandpass'
          ? 100 * Math.pow(8000 / 100, tone)
          : 80 * Math.pow(16000 / 80, tone);
    const q = 0.7 + Math.pow(resonance, 1.5) * 14;
    const lfoRateHz = (safeBpm / 60) * (0.125 + autoMove * 0.375);
    const lfoDepthHz = autoMove <= 0.01 || bypassed ? 0 : freq * autoMove * 0.45;

    const procTarget = bypassed ? 0 : 1;
    const bypTarget = bypassed ? 1 : 0;

    if (immediate) {
      filter.frequency.value = freq;
      filter.Q.value = q;
      lfoOsc.frequency.value = lfoRateHz;
      lfoGain.gain.value = lfoDepthHz;
      processedGain.gain.value = procTarget;
      bypassGain.gain.value = bypTarget;
    } else {
      const t = Number.isFinite(atTime) ? (atTime as number) : (ctx.currentTime || 0);
      filter.frequency.setTargetAtTime(freq, t, PARAM_SMOOTH_SEC);
      filter.Q.setTargetAtTime(q, t, PARAM_SMOOTH_SEC);
      lfoOsc.frequency.setTargetAtTime(lfoRateHz, t, PARAM_SMOOTH_SEC);
      lfoGain.gain.setTargetAtTime(lfoDepthHz, t, PARAM_SMOOTH_SEC);
      processedGain.gain.setTargetAtTime(procTarget, t, PARAM_SMOOTH_SEC);
      bypassGain.gain.setTargetAtTime(bypTarget, t, PARAM_SMOOTH_SEC);
    }
  };

  applyParams(node.params, node.bypassed, bpm, 0, true);

  return {
    id: node.id,
    fxType: 'filter',
    input,
    wetOut: output,
    inlineDryOut: null,
    combinedOut: output,
    get bypassed() {
      return currentBypassed;
    },
    set bypassed(val: boolean) {
      currentBypassed = val;
    },
    isAutoSendGlobal: false,
    get params() {
      return currentParams;
    },
    set params(val: FxNode['params']) {
      currentParams = val as FilterFxParams;
    },
    updateParams(params, bypassed, nextBpm, atTime) {
      applyParams(params as FilterFxParams, bypassed, nextBpm, atTime, false);
    },
    dispose() {
      safeStopSource(lfoOsc);
      safeDisconnect(lfoOsc);
      safeDisconnect(lfoGain);
      safeDisconnect(input);
      safeDisconnect(filter);
      safeDisconnect(processedGain);
      safeDisconnect(bypassGain);
      safeDisconnect(output);
    },
  };
}

function createFilterRiserFxInstance(
  ctx: BaseAudioContext,
  node: FxNode & { fxType: 'filterRiser' },
): FxInstance {
  const input = createStereoGain(ctx, 1);
  const mainFilter = ctx.createBiquadFilter();
  mainFilter.type = 'lowpass';
  mainFilter.Q.value = 2.4;

  const processedGain = createStereoGain(ctx, node.bypassed ? 0 : 1);
  const bypassGain = createStereoGain(ctx, node.bypassed ? 1 : 0);
  const output = createStereoGain(ctx, 1);

  const noiseSource = ctx.createBufferSource();
  noiseSource.buffer = buildWhiteNoiseBuffer(ctx);
  noiseSource.loop = true;

  const noiseHpf = ctx.createBiquadFilter();
  noiseHpf.type = 'highpass';
  noiseHpf.Q.value = 1.0;

  const noiseGain = createStereoGain(ctx, 0);

  input.connect(mainFilter);
  mainFilter.connect(processedGain);
  processedGain.connect(output);

  input.connect(bypassGain);
  bypassGain.connect(output);

  noiseSource.connect(noiseHpf);
  noiseHpf.connect(noiseGain);
  noiseGain.connect(output);

  noiseSource.start(0);

  let currentParams: FilterRiserFxParams = { ...node.params };
  let currentBypassed = node.bypassed;
  let lastProgress = 0;

  const applyProgress = (progress01: number, atTime: number, immediate: boolean): void => {
    const p = clamp01(progress01);
    lastProgress = p;

    const cutoff = computeRiserFrequency(
      currentParams.shape,
      currentParams.startHz,
      currentParams.endHz,
      p,
    );
    const curve = computeRiserCurveProgress(currentParams.shape, p);
    const noiseHpfHz = clampFreq(400 * Math.pow(9000 / 400, curve), 400);
    const lift = clamp01(currentParams.noiseLift);
    const noiseLevel =
      currentBypassed || lift <= 0.001 ? 0 : lift * 0.28 * Math.pow(curve, 1.15);

    if (immediate) {
      mainFilter.frequency.value = cutoff;
      noiseHpf.frequency.value = noiseHpfHz;
      noiseGain.gain.value = noiseLevel;
    } else {
      mainFilter.frequency.setTargetAtTime(cutoff, atTime, PARAM_SMOOTH_SEC);
      noiseHpf.frequency.setTargetAtTime(noiseHpfHz, atTime, PARAM_SMOOTH_SEC);
      noiseGain.gain.setTargetAtTime(noiseLevel, atTime, PARAM_SMOOTH_SEC);
    }
  };

  const applyParams = (
    next: FilterRiserFxParams,
    bypassed: boolean,
    atTime: number | undefined,
    immediate: boolean,
  ): void => {
    currentParams = { ...next };
    currentBypassed = bypassed;
    const procTarget = bypassed ? 0 : 1;
    const bypTarget = bypassed ? 1 : 0;
    const t = Number.isFinite(atTime) ? (atTime as number) : (ctx.currentTime || 0);

    if (immediate) {
      processedGain.gain.value = procTarget;
      bypassGain.gain.value = bypTarget;
    } else {
      processedGain.gain.setTargetAtTime(procTarget, t, PARAM_SMOOTH_SEC);
      bypassGain.gain.setTargetAtTime(bypTarget, t, PARAM_SMOOTH_SEC);
    }

    applyProgress(lastProgress, t, immediate);
  };

  applyParams(node.params, node.bypassed, 0, true);
  // Keep idle noise silent until stage sweep begins
  noiseGain.gain.value = 0;

  return {
    id: node.id,
    fxType: 'filterRiser',
    input,
    wetOut: output,
    inlineDryOut: null,
    combinedOut: output,
    get bypassed() {
      return currentBypassed;
    },
    set bypassed(val: boolean) {
      currentBypassed = val;
    },
    isAutoSendGlobal: false,
    get params() {
      return currentParams;
    },
    set params(val: FxNode['params']) {
      currentParams = val as FilterRiserFxParams;
    },
    updateParams(params, bypassed, _bpm, atTime) {
      applyParams(params as FilterRiserFxParams, bypassed, atTime, false);
    },
    updateProgress(progress01, atTime, immediate = false) {
      applyProgress(progress01, atTime, immediate);
    },
    scheduleRiserAutomation(startSec, durationSec, steps) {
      if (currentBypassed || durationSec <= 0 || steps <= 0) return;

      const lift = clamp01(currentParams.noiseLift);
      const calcAt = (p: number) => {
        const freq = computeRiserFrequency(
          currentParams.shape,
          currentParams.startHz,
          currentParams.endHz,
          p,
        );
        const curve = computeRiserCurveProgress(currentParams.shape, p);
        const hpfHz = clampFreq(400 * Math.pow(9000 / 400, curve), 400);
        const nGain = lift <= 0.001 ? 0 : lift * 0.28 * Math.pow(curve, 1.15);
        return { freq, hpfHz, nGain };
      };

      const startVals = calcAt(0);
      mainFilter.frequency.cancelScheduledValues(startSec);
      noiseHpf.frequency.cancelScheduledValues(startSec);
      noiseGain.gain.cancelScheduledValues(startSec);

      mainFilter.frequency.setValueAtTime(startVals.freq, startSec);
      noiseHpf.frequency.setValueAtTime(startVals.hpfHz, startSec);
      noiseGain.gain.setValueAtTime(startVals.nGain, startSec);

      for (let k = 1; k <= steps; k++) {
        const p = k / steps;
        const tk = startSec + p * durationSec;
        const vals = calcAt(p);
        mainFilter.frequency.exponentialRampToValueAtTime(vals.freq, tk);
        noiseHpf.frequency.exponentialRampToValueAtTime(vals.hpfHz, tk);
        noiseGain.gain.linearRampToValueAtTime(vals.nGain, tk);
      }

      const endSec = startSec + durationSec;
      noiseGain.gain.linearRampToValueAtTime(0, endSec + STAGE_CROSSFADE_SEC);
    },
    dispose() {
      safeStopSource(noiseSource);
      safeDisconnect(noiseSource);
      safeDisconnect(noiseHpf);
      safeDisconnect(noiseGain);
      safeDisconnect(input);
      safeDisconnect(mainFilter);
      safeDisconnect(processedGain);
      safeDisconnect(bypassGain);
      safeDisconnect(output);
    },
  };
}

function createRumbleFxInstance(
  ctx: BaseAudioContext,
  node: FxNode & { fxType: 'rumble' },
  isAutoSendGlobal: boolean,
): FxInstance {
  const input = createStereoGain(ctx, 1);
  const dryGain = createStereoGain(ctx, 1);
  const convolver = ctx.createConvolver();
  const lpf = ctx.createBiquadFilter();
  lpf.type = 'lowpass';
  lpf.Q.value = 1.4;
  const duckerGain = createStereoGain(ctx, 1);
  const wetGain = createStereoGain(ctx, 0);
  const combinedOut = createStereoGain(ctx, 1);

  input.connect(convolver);
  convolver.connect(lpf);
  lpf.connect(duckerGain);
  duckerGain.connect(wetGain);

  dryGain.connect(combinedOut);
  wetGain.connect(combinedOut);

  let currentParams: RumbleFxParams = { ...node.params };
  let currentBypassed = node.bypassed;
  let lastRoomSize = -1;

  const instance: FxInstance = {
    id: node.id,
    fxType: 'rumble',
    input,
    wetOut: wetGain,
    inlineDryOut: dryGain,
    combinedOut,
    get bypassed() {
      return currentBypassed;
    },
    set bypassed(val: boolean) {
      currentBypassed = val;
    },
    isAutoSendGlobal,
    get params() {
      return currentParams;
    },
    set params(val: FxNode['params']) {
      currentParams = val as RumbleFxParams;
    },
    updateParams(params, bypassed, _bpm, atTime) {
      applyParams(params as RumbleFxParams, bypassed, atTime, false);
    },
    triggerSidechainDuck(atTime, bpm, depthOverride) {
      if (currentBypassed) return;
      const depth = depthOverride ?? 0.72;
      if (depth <= 0.01) return;
      const { minGain, attackSec, releaseSec } = computeSidechainCurve(bpm, depth);
      const t0 = Math.max(ctx.currentTime || 0, atTime);
      duckerGain.gain.cancelScheduledValues(t0);
      duckerGain.gain.setValueAtTime(1, t0);
      duckerGain.gain.exponentialRampToValueAtTime(minGain, t0 + attackSec);
      duckerGain.gain.exponentialRampToValueAtTime(1, t0 + attackSec + releaseSec);
    },
    dispose() {
      safeDisconnect(input);
      safeDisconnect(dryGain);
      safeDisconnect(convolver);
      safeDisconnect(lpf);
      safeDisconnect(duckerGain);
      safeDisconnect(wetGain);
      safeDisconnect(combinedOut);
    },
  };

  const applyParams = (
    next: RumbleFxParams,
    bypassed: boolean,
    atTime: number | undefined,
    immediate: boolean,
  ): void => {
    currentParams = { ...next };
    currentBypassed = bypassed;

    const roomSize = clamp01(next.roomSize);
    if (lastRoomSize < 0 || Math.abs(roomSize - lastRoomSize) > 0.02) {
      convolver.buffer = buildRumbleImpulseBuffer(ctx, roomSize);
      lastRoomSize = roomSize;
    }

    const lpfHz = 85 + clamp01(next.tone) * 135;
    const wetLevel = bypassed ? 0 : clamp01(next.subLevel) * 0.95;
    const dryLevel = bypassed
      ? instance.isAutoSendGlobal
        ? 0
        : 1
      : computeAutoSendDryGain('rumble', next.dryPass, instance.isAutoSendGlobal);

    if (immediate) {
      lpf.frequency.value = lpfHz;
      wetGain.gain.value = wetLevel;
      dryGain.gain.value = dryLevel;
    } else {
      const t = Number.isFinite(atTime) ? (atTime as number) : (ctx.currentTime || 0);
      lpf.frequency.setTargetAtTime(lpfHz, t, PARAM_SMOOTH_SEC);
      wetGain.gain.setTargetAtTime(wetLevel, t, PARAM_SMOOTH_SEC);
      dryGain.gain.setTargetAtTime(dryLevel, t, PARAM_SMOOTH_SEC);
    }
  };

  applyParams(node.params, node.bypassed, 0, true);
  return instance;
}

function createTapeDelayFxInstance(
  ctx: BaseAudioContext,
  node: FxNode & { fxType: 'tapeDelay' },
  bpm: number,
  isAutoSendGlobal: boolean,
): FxInstance {
  const input = createStereoGain(ctx, 1);
  const dryGain = createStereoGain(ctx, 1);
  const delay = ctx.createDelay(4.0);
  const lpFilter = ctx.createBiquadFilter();
  lpFilter.type = 'lowpass';
  lpFilter.Q.value = 0.707;
  const feedbackGain = createStereoGain(ctx, 0);
  const wetGain = createStereoGain(ctx, 0);
  const combinedOut = createStereoGain(ctx, 1);

  input.connect(delay);
  delay.connect(lpFilter);
  lpFilter.connect(feedbackGain);
  feedbackGain.connect(delay);
  lpFilter.connect(wetGain);

  dryGain.connect(combinedOut);
  wetGain.connect(combinedOut);

  let currentParams: TapeDelayFxParams = { ...node.params };
  let currentBypassed = node.bypassed;

  const instance: FxInstance = {
    id: node.id,
    fxType: 'tapeDelay',
    input,
    wetOut: wetGain,
    inlineDryOut: dryGain,
    combinedOut,
    get bypassed() {
      return currentBypassed;
    },
    set bypassed(val: boolean) {
      currentBypassed = val;
    },
    isAutoSendGlobal,
    get params() {
      return currentParams;
    },
    set params(val: FxNode['params']) {
      currentParams = val as TapeDelayFxParams;
    },
    updateParams(params, bypassed, nextBpm, atTime) {
      applyParams(params as TapeDelayFxParams, bypassed, nextBpm, atTime, false);
    },
    dispose() {
      safeDisconnect(input);
      safeDisconnect(dryGain);
      safeDisconnect(delay);
      safeDisconnect(lpFilter);
      safeDisconnect(feedbackGain);
      safeDisconnect(wetGain);
      safeDisconnect(combinedOut);
    },
  };

  const applyParams = (
    next: TapeDelayFxParams,
    bypassed: boolean,
    nextBpm: number,
    atTime: number | undefined,
    immediate: boolean,
  ): void => {
    currentParams = { ...next };
    currentBypassed = bypassed;

    const delayTimeSec = syncFractionToSeconds(next.sync, nextBpm);
    const feedback = Math.min(0.85, Math.max(0, clamp01(next.echoes) * 0.85));
    const darknessHz = 9000 * Math.pow(650 / 9000, clamp01(next.darkness));
    const mix = clamp01(next.mix);
    const wetLevel = bypassed ? 0 : mix;
    const dryLevel = bypassed
      ? instance.isAutoSendGlobal
        ? 0
        : 1
      : computeAutoSendDryGain('tapeDelay', true, instance.isAutoSendGlobal) * (1 - mix);

    if (immediate) {
      delay.delayTime.value = delayTimeSec;
      feedbackGain.gain.value = feedback;
      lpFilter.frequency.value = darknessHz;
      wetGain.gain.value = wetLevel;
      dryGain.gain.value = dryLevel;
    } else {
      const t = Number.isFinite(atTime) ? (atTime as number) : (ctx.currentTime || 0);
      delay.delayTime.setTargetAtTime(delayTimeSec, t, PARAM_SMOOTH_SEC);
      feedbackGain.gain.setTargetAtTime(feedback, t, PARAM_SMOOTH_SEC);
      lpFilter.frequency.setTargetAtTime(darknessHz, t, PARAM_SMOOTH_SEC);
      wetGain.gain.setTargetAtTime(wetLevel, t, PARAM_SMOOTH_SEC);
      dryGain.gain.setTargetAtTime(dryLevel, t, PARAM_SMOOTH_SEC);
    }
  };

  applyParams(node.params, node.bypassed, bpm, 0, true);
  return instance;
}

function createHallSpaceFxInstance(
  ctx: BaseAudioContext,
  node: FxNode & { fxType: 'hallSpace' },
  isAutoSendGlobal: boolean,
): FxInstance {
  const input = createStereoGain(ctx, 1);
  const dryGain = createStereoGain(ctx, 1);
  const hpf = ctx.createBiquadFilter();
  hpf.type = 'highpass';
  hpf.Q.value = 0.707;
  const convolver = ctx.createConvolver();
  const wetGain = createStereoGain(ctx, 0);
  const combinedOut = createStereoGain(ctx, 1);

  input.connect(hpf);
  hpf.connect(convolver);
  convolver.connect(wetGain);

  dryGain.connect(combinedOut);
  wetGain.connect(combinedOut);

  let currentParams: HallSpaceFxParams = { ...node.params };
  let currentBypassed = node.bypassed;
  let lastSize = -1;

  const instance: FxInstance = {
    id: node.id,
    fxType: 'hallSpace',
    input,
    wetOut: wetGain,
    inlineDryOut: dryGain,
    combinedOut,
    get bypassed() {
      return currentBypassed;
    },
    set bypassed(val: boolean) {
      currentBypassed = val;
    },
    isAutoSendGlobal,
    get params() {
      return currentParams;
    },
    set params(val: FxNode['params']) {
      currentParams = val as HallSpaceFxParams;
    },
    updateParams(params, bypassed, _bpm, atTime) {
      applyParams(params as HallSpaceFxParams, bypassed, atTime, false);
    },
    dispose() {
      safeDisconnect(input);
      safeDisconnect(dryGain);
      safeDisconnect(hpf);
      safeDisconnect(convolver);
      safeDisconnect(wetGain);
      safeDisconnect(combinedOut);
    },
  };

  const applyParams = (
    next: HallSpaceFxParams,
    bypassed: boolean,
    atTime: number | undefined,
    immediate: boolean,
  ): void => {
    currentParams = { ...next };
    currentBypassed = bypassed;

    const size = clamp01(next.size);
    if (lastSize < 0 || Math.abs(size - lastSize) > 0.02) {
      convolver.buffer = buildHallImpulseBuffer(ctx, size);
      lastSize = size;
    }

    const lowCutHz = clampFreq(next.lowCutHz, 180);
    const mix = clamp01(next.mix);
    const wetLevel = bypassed ? 0 : mix;
    const dryLevel = bypassed
      ? instance.isAutoSendGlobal
        ? 0
        : 1
      : computeAutoSendDryGain('hallSpace', true, instance.isAutoSendGlobal) * (1 - mix);

    if (immediate) {
      hpf.frequency.value = lowCutHz;
      wetGain.gain.value = wetLevel;
      dryGain.gain.value = dryLevel;
    } else {
      const t = Number.isFinite(atTime) ? (atTime as number) : (ctx.currentTime || 0);
      hpf.frequency.setTargetAtTime(lowCutHz, t, PARAM_SMOOTH_SEC);
      wetGain.gain.setTargetAtTime(wetLevel, t, PARAM_SMOOTH_SEC);
      dryGain.gain.setTargetAtTime(dryLevel, t, PARAM_SMOOTH_SEC);
    }
  };

  applyParams(node.params, node.bypassed, 0, true);
  return instance;
}

function createDriveChopFxInstance(
  ctx: BaseAudioContext,
  node: FxNode & { fxType: 'driveChop' },
): FxInstance {
  const input = createStereoGain(ctx, 1);
  const dryGain = createStereoGain(ctx, 1);
  const shaper = ctx.createWaveShaper();
  shaper.oversample = '2x';
  const wetGain = createStereoGain(ctx, 0);
  const chopSum = createStereoGain(ctx, 1);
  const chopGateGain = createStereoGain(ctx, 1);

  input.connect(dryGain);
  input.connect(shaper);
  shaper.connect(wetGain);

  dryGain.connect(chopSum);
  wetGain.connect(chopSum);
  chopSum.connect(chopGateGain);

  let currentParams: DriveChopFxParams = { ...node.params };
  let currentBypassed = node.bypassed;
  let lastGrit = -1;

  const applyParams = (
    next: DriveChopFxParams,
    bypassed: boolean,
    atTime: number | undefined,
    immediate: boolean,
  ): void => {
    currentParams = { ...next };
    currentBypassed = bypassed;

    const grit = clamp01(next.grit);
    if (lastGrit < 0 || Math.abs(grit - lastGrit) > 0.01) {
      shaper.curve = buildTanhCurve(grit);
      lastGrit = grit;
    }

    const mix = clamp01(next.mix);
    const wetLevel = bypassed ? 0 : mix;
    const dryLevel = bypassed ? 1 : 1 - mix;
    const t = Number.isFinite(atTime) ? (atTime as number) : (ctx.currentTime || 0);

    if (immediate) {
      wetGain.gain.value = wetLevel;
      dryGain.gain.value = dryLevel;
      if (bypassed || next.chop === 'off') {
        chopGateGain.gain.value = 1;
      }
    } else {
      wetGain.gain.setTargetAtTime(wetLevel, t, PARAM_SMOOTH_SEC);
      dryGain.gain.setTargetAtTime(dryLevel, t, PARAM_SMOOTH_SEC);
      if (bypassed || next.chop === 'off') {
        chopGateGain.gain.cancelScheduledValues(t);
        chopGateGain.gain.setTargetAtTime(1, t, 0.005);
      }
    }
  };

  applyParams(node.params, node.bypassed, 0, true);

  return {
    id: node.id,
    fxType: 'driveChop',
    input,
    wetOut: chopGateGain,
    inlineDryOut: null,
    combinedOut: chopGateGain,
    get bypassed() {
      return currentBypassed;
    },
    set bypassed(val: boolean) {
      currentBypassed = val;
    },
    isAutoSendGlobal: false,
    get params() {
      return currentParams;
    },
    set params(val: FxNode['params']) {
      currentParams = val as DriveChopFxParams;
    },
    updateParams(params, bypassed, _bpm, atTime) {
      applyParams(params as DriveChopFxParams, bypassed, atTime, false);
    },
    scheduleChop(startTime, durationSec, bpm) {
      if (!Number.isFinite(startTime) || !Number.isFinite(durationSec) || durationSec <= 0) {
        return;
      }
      const t0 = Math.max(0, startTime);
      const gainParam = chopGateGain.gain;
      gainParam.cancelScheduledValues(t0);

      if (currentBypassed || currentParams.chop === 'off') {
        gainParam.setTargetAtTime(1, t0, 0.005);
        return;
      }

      const safeBpm = Number.isFinite(bpm) ? Math.min(220, Math.max(60, bpm)) : 132;
      const beatSec = 60 / safeBpm;
      const endTime = t0 + durationSec;

      if (currentParams.chop === 'stutter') {
        const step16 = beatSec / 4;
        const step32 = beatSec / 8;
        let idx = 0;
        let cursor = t0;
        while (cursor < endTime - 0.001) {
          const isStutterSlot = idx % 4 === 3;
          if (isStutterSlot) {
            for (let sub = 0; sub < 2 && cursor < endTime - 0.001; sub++) {
              const sliceEnd = Math.min(endTime, cursor + step32);
              const openUntil = cursor + (sliceEnd - cursor) * 0.55;
              const edge = Math.min(0.003, (sliceEnd - cursor) * 0.15);
              gainParam.setValueAtTime(1, cursor);
              gainParam.setValueAtTime(1, Math.max(cursor, openUntil - edge));
              gainParam.linearRampToValueAtTime(0.03, openUntil);
              gainParam.linearRampToValueAtTime(1, sliceEnd);
              cursor += step32;
            }
          } else {
            const sliceEnd = Math.min(endTime, cursor + step16);
            const openUntil = cursor + (sliceEnd - cursor) * 0.58;
            const edge = Math.min(0.003, (sliceEnd - cursor) * 0.15);
            gainParam.setValueAtTime(1, cursor);
            gainParam.setValueAtTime(1, Math.max(cursor, openUntil - edge));
            gainParam.linearRampToValueAtTime(0.03, openUntil);
            gainParam.linearRampToValueAtTime(1, sliceEnd);
            cursor += step16;
          }
          idx += 1;
        }
        gainParam.setValueAtTime(1, endTime);
        return;
      }

      const stepSec = currentParams.chop === '8th' ? beatSec / 2 : beatSec / 4;
      const openRatio = currentParams.chop === '8th' ? 0.55 : 0.5;
      let cursor = t0;
      while (cursor < endTime - 0.001) {
        const sliceEnd = Math.min(endTime, cursor + stepSec);
        const span = sliceEnd - cursor;
        const openEnd = cursor + span * openRatio;
        const edge = Math.min(0.004, span * 0.12);
        gainParam.setValueAtTime(1, cursor);
        gainParam.setValueAtTime(1, Math.max(cursor, openEnd - edge));
        gainParam.linearRampToValueAtTime(0.03, openEnd);
        gainParam.linearRampToValueAtTime(1, sliceEnd);
        cursor += stepSec;
      }
      gainParam.setValueAtTime(1, endTime);
    },
    dispose() {
      safeDisconnect(input);
      safeDisconnect(dryGain);
      safeDisconnect(shaper);
      safeDisconnect(wetGain);
      safeDisconnect(chopSum);
      safeDisconnect(chopGateGain);
    },
  };
}

function getSoundDuckDepth(node: SoundNode): number {
  switch (node.soundType) {
    case 'acid303':
      return clamp01(node.params.duckDepth);
    case 'subBass':
      return clamp01(node.params.duck);
    case 'darkPad':
      return clamp01(node.params.duckDepth);
    default:
      return 0;
  }
}

export function createFxAudioGraph(
  ctx: BaseAudioContext,
  destination: AudioNode,
  options?: FxGraphOptions,
): FxAudioGraph {
  const bakeSidechain = options?.bakeSidechain !== false;
  const orbitInputs = new Map<number, GainNode>();
  const soundBuses = new Map<string, SoundBusEntry>();
  const fxInstances = new Map<string, FxInstance>();
  const stageGates = new Map<string, GainNode>();
  /** Per-gate crossfade log, so a cancelled future ramp restarts from the value actually playing. */
  const stageGateRamps = new Map<string, readonly GateRamp[]>();
  const stageRiserIds = new Map<string, string[]>();
  // Shared FX process their summed wet input once. Raw sound dry feeds stay separate so
  // a parallel Kick can be a send while an Acid through that same FX stays inline.
  const dryRoutes = new Map<string, { gain: GainNode; stages: ReadonlySet<string> }>();
  const dryRouteRamps = new Map<string, readonly GateRamp[]>();

  let currentDoc: PatchDocument | null = null;
  let activeStageId = '';
  let disposed = false;

  const getOrbitInput = (orbitId: number): GainNode => {
    const key = Number.isFinite(orbitId) ? orbitId : 0;
    let node = orbitInputs.get(key);
    if (!node) {
      node = createStereoGain(ctx, 1);
      orbitInputs.set(key, node);
    }
    return node;
  };

  const teardownInternal = (): void => {
    for (const orbitNode of orbitInputs.values()) {
      safeDisconnect(orbitNode);
    }
    for (const fx of fxInstances.values()) {
      fx.dispose();
    }
    fxInstances.clear();

    for (const bus of soundBuses.values()) {
      safeDisconnect(bus.duckerGain);
      safeDisconnect(bus.muteGain);
    }
    soundBuses.clear();

    for (const gate of stageGates.values()) {
      safeDisconnect(gate);
    }
    stageGates.clear();
    stageGateRamps.clear();
    stageRiserIds.clear();
    for (const route of dryRoutes.values()) safeDisconnect(route.gain);
    dryRoutes.clear();
    dryRouteRamps.clear();
  };

  const setActiveStageGate = (stageId: string, atTime?: number): void => {
    if (disposed) return;
    activeStageId = stageId;
    const t = Number.isFinite(atTime) ? (atTime as number) : (ctx.currentTime || 0);

    for (const [id, gate] of stageGates.entries()) {
      const target = id === stageId ? 1 : 0;
      const governing = rampGoverningAt(stageGateRamps.get(id) ?? [], t);
      const startVal = governing ? rampValueAt(governing, t) : gate.gain.value;
      gate.gain.cancelScheduledValues(t);
      gate.gain.setValueAtTime(startVal, t);
      gate.gain.linearRampToValueAtTime(target, t + STAGE_CROSSFADE_SEC);
      const next: GateRamp = { at: t, from: startVal, to: target };
      stageGateRamps.set(id, governing ? [governing, next] : [next]);
    }
    for (const [id, route] of dryRoutes) {
      const target = route.stages.has(stageId) ? 1 : 0;
      const governing = rampGoverningAt(dryRouteRamps.get(id) ?? [], t);
      const startVal = governing ? rampValueAt(governing, t) : route.gain.gain.value;
      route.gain.gain.cancelScheduledValues(t);
      route.gain.gain.setValueAtTime(startVal, t);
      route.gain.gain.linearRampToValueAtTime(target, t + STAGE_CROSSFADE_SEC);
      const next: GateRamp = { at: t, from: startVal, to: target };
      dryRouteRamps.set(id, governing ? [governing, next] : [next]);
    }
  };

  const syncTopology = (doc: PatchDocument, topology: TopologyAnalysis): void => {
    if (disposed) return;

    teardownInternal();
    currentDoc = doc;

    const nodeById = new Map(doc.nodes.map((n) => [n.id, n]));
    const soundNodes = doc.nodes.filter((n): n is SoundNode => n.kind === 'sound');
    const anySolo = soundNodes.some((s) => s.solo);

    // Collect stage IDs and initialize Stage Gate GainNodes
    const stageIds: string[] = [];
    const seenStages = new Set<string>();
    for (const id of doc.stageOrder) {
      const node = nodeById.get(id);
      if (node && node.kind === 'stage' && !seenStages.has(id)) {
        stageIds.push(id);
        seenStages.add(id);
      }
    }
    for (const node of doc.nodes) {
      if (node.kind === 'stage' && !seenStages.has(node.id)) {
        stageIds.push(node.id);
        seenStages.add(node.id);
      }
    }

    const desiredActive =
      activeStageId && seenStages.has(activeStageId)
        ? activeStageId
        : doc.transport.activeStageId;
    activeStageId = desiredActive;

    for (const stageId of stageIds) {
      const initialVal = stageId === desiredActive ? 1 : 0;
      const gate = createStereoGain(ctx, initialVal);
      gate.connect(destination);
      stageGates.set(stageId, gate);
      stageGateRamps.set(stageId, [holdRamp(initialVal)]);
    }

    // Analyze reachable paths, deduplicated edges, and autoSend flags
    const reachableSoundIds = new Set<string>();
    const reachableFxIds = new Set<string>();
    const edgePairs = new Map<string, { source: string; target: string }>();
    const dryStagesBySoundEdge = new Map<string, Set<string>>();

    const recordEdge = (source: string, target: string) => {
      const key = `${source}=>${target}`;
      if (!edgePairs.has(key)) {
        edgePairs.set(key, { source, target });
      }
    };

    for (const stageId of stageIds) {
      const paths = topology.pathsByStage[stageId] ?? [];
      const risersForStage = new Set<string>();

      for (const path of paths) {
        if (path.soundNodeId !== null) {
          reachableSoundIds.add(path.soundNodeId);
          if (path.fxChainIds.length === 0) {
            recordEdge(path.soundNodeId, stageId);
          } else {
            recordEdge(path.soundNodeId, path.fxChainIds[0]);
            const firstFx = path.fxChainIds[0];
            const dryKey = `${path.soundNodeId}=>${firstFx}`;
            let dryStages = dryStagesBySoundEdge.get(dryKey);
            if (!dryStages) { dryStages = new Set(); dryStagesBySoundEdge.set(dryKey, dryStages); }
            if (!path.autoSendFxIds.has(firstFx)) dryStages.add(stageId);
          }
        }

        for (let i = 0; i < path.fxChainIds.length; i++) {
          const fxId = path.fxChainIds[i];
          reachableFxIds.add(fxId);

          const fxNode = nodeById.get(fxId);
          if (fxNode && fxNode.kind === 'fx' && fxNode.fxType === 'filterRiser') {
            risersForStage.add(fxId);
          }

          if (i < path.fxChainIds.length - 1) {
            recordEdge(fxId, path.fxChainIds[i + 1]);
          } else {
            recordEdge(fxId, stageId);
          }
        }
      }

      if (risersForStage.size > 0) {
        stageRiserIds.set(stageId, Array.from(risersForStage));
      }
    }

    // Create Sound buses & wire from persistent orbitInputs
    for (const sound of soundNodes) {
      if (!reachableSoundIds.has(sound.id)) continue;
      const isAudible = !sound.muted && (!anySolo || sound.solo);
      const duckerGain = createStereoGain(ctx, 1);
      const muteGain = createStereoGain(ctx, isAudible ? 1 : 0);
      duckerGain.connect(muteGain);

      const orbitIn = getOrbitInput(sound.orbitId);
      orbitIn.connect(duckerGain);

      soundBuses.set(sound.id, {
        node: sound,
        isAudible,
        duckerGain,
        muteGain,
        output: muteGain,
      });
    }

    // Create FX instances (once per FX node ID, even with fan-in)
    for (const fxId of reachableFxIds) {
      const fxNode = nodeById.get(fxId);
      if (!fxNode || fxNode.kind !== 'fx') continue;

      let instance: FxInstance;
      switch (fxNode.fxType) {
        case 'filter':
          instance = createFilterFxInstance(ctx, fxNode, doc.meta.bpm);
          break;
        case 'filterRiser':
          instance = createFilterRiserFxInstance(ctx, fxNode);
          break;
        case 'rumble':
          instance = createRumbleFxInstance(ctx, fxNode, false);
          break;
        case 'tapeDelay':
          instance = createTapeDelayFxInstance(ctx, fxNode, doc.meta.bpm, false);
          break;
        case 'hallSpace':
          instance = createHallSpaceFxInstance(ctx, fxNode, false);
          break;
        case 'driveChop':
          instance = createDriveChopFxInstance(ctx, fxNode);
          break;
      }

      fxInstances.set(fxId, instance);
    }

    // Wire deduplicated edges
    for (const { source, target } of edgePairs.values()) {
      const sourceSound = soundBuses.get(source);
      const sourceFx = fxInstances.get(source);
      const targetFx = fxInstances.get(target);
      const targetStage = stageGates.get(target);

      if (sourceSound && targetFx) {
        sourceSound.output.connect(targetFx.input);
        if (targetFx.inlineDryOut) {
          const key = `${source}=>${target}`;
          const stages = dryStagesBySoundEdge.get(key) ?? new Set<string>();
          const initial = stages.has(desiredActive) ? 1 : 0;
          const gain = createStereoGain(ctx, initial);
          sourceSound.output.connect(gain);
          gain.connect(targetFx.inlineDryOut);
          dryRoutes.set(key, { gain, stages });
          dryRouteRamps.set(key, [holdRamp(initial)]);
        }
      } else if (sourceSound && targetStage) {
        sourceSound.output.connect(targetStage);
      } else if (sourceFx && targetFx) {
        sourceFx.combinedOut.connect(targetFx.input);
        // An upstream FX return is already processed sound. Preserve it through the
        // downstream mix; any original dry was removed at its first send FX.
        if (targetFx.inlineDryOut) sourceFx.combinedOut.connect(targetFx.inlineDryOut);
      } else if (sourceFx && targetStage) {
        sourceFx.wetOut.connect(targetStage);
        if (sourceFx.inlineDryOut) {
          sourceFx.inlineDryOut.connect(targetStage);
        }
      }
    }
  };

  const updateFxParam = (
    fxNodeId: string,
    params: FxNode['params'],
    bpm: number,
    atTime?: number,
  ): void => {
    if (disposed) return;
    const fx = fxInstances.get(fxNodeId);
    if (!fx) return;
    const nodeInDoc = currentDoc?.nodes.find((n) => n.id === fxNodeId);
    const bypassed = nodeInDoc?.kind === 'fx' ? nodeInDoc.bypassed : fx.bypassed;
    fx.updateParams(params, bypassed, bpm, atTime);
  };

  const updateSoundParams = (node: SoundNode, atTime?: number): void => {
    const bus = soundBuses.get(node.id);
    if (disposed || !bus) return;
    const previousDepth = getSoundDuckDepth(bus.node);
    bus.node = node;
    if (previousDepth > 0.01 && getSoundDuckDepth(node) <= 0.01) {
      const time = Number.isFinite(atTime) ? (atTime as number) : (ctx.currentTime || 0);
      bus.duckerGain.gain.cancelScheduledValues(time);
      bus.duckerGain.gain.setTargetAtTime(1, time, PARAM_SMOOTH_SEC);
    }
  };

  const updateStageProgress = (stageId: string, progress01: number, atTime?: number): void => {
    if (disposed) return;
    const riserIds = stageRiserIds.get(stageId);
    if (!riserIds || riserIds.length === 0) return;
    const t = Number.isFinite(atTime) ? (atTime as number) : (ctx.currentTime || 0);
    for (const riserId of riserIds) {
      const fx = fxInstances.get(riserId);
      fx?.updateProgress?.(progress01, t, false);
    }
  };

  const scheduleChopGate = (startTime: number, durationSec: number, bpm: number): void => {
    if (disposed) return;
    for (const fx of fxInstances.values()) {
      fx.scheduleChop?.(startTime, durationSec, bpm);
    }
  };

  const triggerSidechain = (atTime: number, bpm: number, depthOverride?: number): void => {
    if (disposed || !bakeSidechain) return;
    if (!currentDoc?.meta.autoSidechain) return;
    if (!Number.isFinite(atTime)) return;

    const t0 = Math.max(ctx.currentTime || 0, atTime);

    for (const bus of soundBuses.values()) {
      if (!bus.isAudible) continue;
      if (bus.node.role !== 'bass' && bus.node.role !== 'space') continue;
      const depth = depthOverride ?? getSoundDuckDepth(bus.node);
      if (depth <= 0.01) continue;

      const { minGain, attackSec, releaseSec } = computeSidechainCurve(bpm, depth);
      const param = bus.duckerGain.gain;
      param.cancelScheduledValues(t0);
      param.setValueAtTime(1, t0);
      param.exponentialRampToValueAtTime(minGain, t0 + attackSec);
      param.exponentialRampToValueAtTime(1, t0 + attackSec + releaseSec);
    }

    for (const fx of fxInstances.values()) {
      if (fx.fxType === 'rumble') {
        fx.triggerSidechainDuck?.(t0, bpm, depthOverride);
      }
    }
  };

  const scheduleOfflineAutomation = (
    doc: PatchDocument,
    topology: TopologyAnalysis,
    bpm: number,
    kickOnsetTimesSec: readonly number[],
  ): void => {
    if (disposed) return;
    const safeBpm = Number.isFinite(bpm) ? Math.min(240, Math.max(40, bpm)) : 132;
    const barSec = (60 / safeBpm) * 4;
    const nodeById = new Map(doc.nodes.map((n) => [n.id, n]));

    let cursorSec = 0;
    const stageWindows: { stage: StageNode; startSec: number; durationSec: number }[] = [];

    for (const stageId of doc.stageOrder) {
      const stageNode = nodeById.get(stageId);
      if (!stageNode || stageNode.kind !== 'stage') continue;
      const durationSec = stageNode.bars * barSec;
      stageWindows.push({ stage: stageNode, startSec: cursorSec, durationSec });
      cursorSec += durationSec;
    }

    // 1. Stage Gate automation
    if (stageWindows.length > 0) {
      const firstId = stageWindows[0].stage.id;
      activeStageId = firstId;
      for (const [id, gate] of stageGates.entries()) {
        const initVal = id === firstId ? 1 : 0;
        gate.gain.setValueAtTime(initVal, 0);
        stageGateRamps.set(id, [holdRamp(initVal)]);
      }
      for (const [id, route] of dryRoutes) {
        const initial = route.stages.has(firstId) ? 1 : 0;
        route.gain.gain.setValueAtTime(initial, 0);
        dryRouteRamps.set(id, [holdRamp(initial)]);
      }

      for (let i = 1; i < stageWindows.length; i++) {
        const { stage, startSec } = stageWindows[i];
        setActiveStageGate(stage.id, startSec);
      }
    }

    // 2. Filter Riser sweeps & Noise Lift automation per stage window
    for (const { stage, startSec, durationSec } of stageWindows) {
      const paths = topology.pathsByStage[stage.id] ?? [];
      const seenRisers = new Set<string>();
      for (const path of paths) {
        for (const fxId of path.fxChainIds) {
          if (seenRisers.has(fxId)) continue;
          const fx = fxInstances.get(fxId);
          if (fx && fx.fxType === 'filterRiser') {
            seenRisers.add(fxId);
            const steps = Math.max(16, stage.bars * 4);
            fx.scheduleRiserAutomation?.(startSec, durationSec, steps);
          }
        }
      }
    }

    // 3. Drive & Chop rhythmic gating across the full arrangement
    if (cursorSec > 0) {
      scheduleChopGate(0, cursorSec, safeBpm);
    }

    // 4. Kick sidechain triggers (deduplicated for layered kick voices)
    const sortedOnsets = kickOnsetTimesSec
      .filter((t) => Number.isFinite(t) && t >= 0)
      .slice()
      .sort((a, b) => a - b);

    let lastOnset = -1;
    for (const onset of sortedOnsets) {
      if (lastOnset >= 0 && onset - lastOnset < 1e-4) continue;
      lastOnset = onset;
      triggerSidechain(onset, safeBpm);
    }
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    teardownInternal();
    orbitInputs.clear();
    currentDoc = null;
  };

  return {
    ctx,
    syncTopology,
    getOrbitInput,
    updateFxParam,
    updateSoundParams,
    setActiveStageGate,
    updateStageProgress,
    scheduleChopGate,
    triggerSidechain,
    scheduleOfflineAutomation,
    dispose,
  };
}
