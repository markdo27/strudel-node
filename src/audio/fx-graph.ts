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
import {
  buildWhiteNoiseBuffer,
  createCrossfadeConvolver,
  getHallImpulse,
  getRumbleImpulse,
  irSizeBucket,
} from './hall-ir';
import {
  STAGE_CROSSFADE_SEC,
  createStageGateBank,
  findTailCarriers,
  tailReleaseSec,
} from './stage-routing';

export interface FxGraphOptions {
  bakeSidechain?: boolean;
}

export interface FxAudioGraph {
  readonly ctx: BaseAudioContext;
  syncTopology(doc: PatchDocument, topology: TopologyAnalysis): void;
  getOrbitInput(orbitId: number): GainNode;
  updateFxParam(fxNodeId: string, params: FxNode['params'], bpm: number, atTime?: number): void;
  updateSoundParams(node: SoundNode, atTime?: number): void;
  /** Ramp mute, solo and FX bypass to the document's flags without rebuilding the graph. */
  applyMixState(doc: PatchDocument, bpm: number, atTime?: number): void;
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
const PARAM_SMOOTH_SEC = 0.02;
/** Mute, solo and bypass ramp time: short enough to feel instant, long enough not to click. */
const MIX_RAMP_SEC = 0.015;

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

const stageGateKey = (stageId: string): string => `stage:${stageId}`;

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
    if (irSizeBucket(roomSize) !== lastRoomSize) {
      convolver.buffer = getRumbleImpulse(ctx, roomSize);
      lastRoomSize = irSizeBucket(roomSize);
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
  const convolver = createCrossfadeConvolver(ctx);
  const wetGain = createStereoGain(ctx, 0);
  const combinedOut = createStereoGain(ctx, 1);

  input.connect(hpf);
  hpf.connect(convolver.input);
  convolver.output.connect(wetGain);

  dryGain.connect(combinedOut);
  wetGain.connect(combinedOut);

  let currentParams: HallSpaceFxParams = { ...node.params };
  let currentBypassed = node.bypassed;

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
      convolver.dispose();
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

    // Cached per size bucket; the live swap waits for the knob to settle, then crossfades.
    convolver.setBuffer(getHallImpulse(ctx, clamp01(next.size)), immediate);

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
  // Every Stage-dependent gain: direct Stage gates, FX inputs, FX links, FX outputs and dry
  // feeds. Shared FX process their summed wet input once; raw sound dry feeds stay separate so
  // a parallel Kick can be a send while an Acid through that same FX stays inline.
  const gates = createStageGateBank();
  const stageRiserIds = new Map<string, string[]>();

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

    gates.clear();
    stageRiserIds.clear();
  };

  const setActiveStageGate = (stageId: string, atTime?: number): void => {
    if (disposed) return;
    activeStageId = stageId;
    const t = Number.isFinite(atTime) ? (atTime as number) : (ctx.currentTime || 0);

    gates.setActive(stageId, t);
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
      gates.add(stageGateKey(stageId), createStereoGain(ctx, 0), new Set([stageId]), desiredActive)
        .connect(destination);
    }

    // Analyze reachable paths, deduplicated edges, and autoSend flags
    const reachableSoundIds = new Set<string>();
    const reachableFxIds = new Set<string>();
    const edgePairs = new Map<string, { source: string; target: string }>();
    const dryStagesBySoundEdge = new Map<string, Set<string>>();
    // Stages each cable carries signal for, so FX inputs and outputs gate per Stage.
    const stagesByEdge = new Map<string, Set<string>>();

    const recordEdge = (source: string, target: string, stageId: string) => {
      const key = `${source}=>${target}`;
      if (!edgePairs.has(key)) {
        edgePairs.set(key, { source, target });
      }
      const stages = stagesByEdge.get(key) ?? new Set<string>();
      stages.add(stageId);
      stagesByEdge.set(key, stages);
    };

    for (const stageId of stageIds) {
      const paths = topology.pathsByStage[stageId] ?? [];
      const risersForStage = new Set<string>();

      for (const path of paths) {
        if (path.soundNodeId !== null) {
          reachableSoundIds.add(path.soundNodeId);
          if (path.fxChainIds.length === 0) {
            recordEdge(path.soundNodeId, stageId, stageId);
          } else {
            recordEdge(path.soundNodeId, path.fxChainIds[0], stageId);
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
            recordEdge(fxId, path.fxChainIds[i + 1], stageId);
          } else {
            recordEdge(fxId, stageId, stageId);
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

    wireEdges(edgePairs.values(), stagesByEdge, dryStagesBySoundEdge, desiredActive, doc.meta.bpm);
  };

  /**
   * Wire the deduplicated cables. Sound to Stage goes through the Stage's own gate. Every FX
   * input cable gets a fast gate for the Stages that use it, and every FX gets one output gate
   * for the Stages it feeds; that output gate releases slowly when the FX carries a tail.
   */
  const wireEdges = (
    edges: Iterable<{ source: string; target: string }>,
    stagesByEdge: ReadonlyMap<string, ReadonlySet<string>>,
    dryStagesBySoundEdge: ReadonlyMap<string, ReadonlySet<string>>,
    active: string,
    bpm: number,
  ): void => {
    const edgeList = [...edges];
    const fxTypes = new Map([...fxInstances].map(([id, fx]) => [id, fx.fxType as string]));
    const tailCarriers = findTailCarriers(
      fxTypes,
      edgeList.filter((e) => fxInstances.has(e.source) && fxInstances.has(e.target)),
    );
    const releaseSec = tailReleaseSec(bpm);
    const releaseFor = (fxId: string): number => (tailCarriers.has(fxId) ? releaseSec : STAGE_CROSSFADE_SEC);
    const fxOutStages = new Map<string, Set<string>>();
    const noStages: ReadonlySet<string> = new Set<string>();

    for (const { source, target } of edgeList) {
      const key = `${source}=>${target}`;
      const stages = stagesByEdge.get(key) ?? noStages;
      const sourceSound = soundBuses.get(source);
      const sourceFx = fxInstances.get(source);
      const targetFx = fxInstances.get(target);
      const targetStage = gates.get(stageGateKey(target));

      if (sourceSound && targetFx) {
        const inGate = gates.add(`in:${key}`, createStereoGain(ctx, 0), stages, active);
        sourceSound.output.connect(inGate);
        inGate.connect(targetFx.input);
        if (targetFx.inlineDryOut) {
          const dryStages = dryStagesBySoundEdge.get(key) ?? noStages;
          const dry = gates.add(`dry:${key}`, createStereoGain(ctx, 0), dryStages, active);
          sourceSound.output.connect(dry);
          dry.connect(targetFx.inlineDryOut);
        }
      } else if (sourceSound && targetStage) {
        sourceSound.output.connect(targetStage);
      } else if (sourceFx && targetFx) {
        const link = gates.add(`link:${key}`, createStereoGain(ctx, 0), stages, active, releaseFor(source));
        sourceFx.combinedOut.connect(link);
        link.connect(targetFx.input);
        // An upstream FX return is already processed sound. Preserve it through the
        // downstream mix; any original dry was removed at its first send FX.
        if (targetFx.inlineDryOut) link.connect(targetFx.inlineDryOut);
      } else if (sourceFx && targetStage) {
        fxOutStages.set(source, new Set([...(fxOutStages.get(source) ?? []), ...stages]));
      }
    }

    for (const [fxId, stages] of fxOutStages) {
      const fx = fxInstances.get(fxId);
      if (!fx) continue;
      const out = gates.add(`out:${fxId}`, createStereoGain(ctx, 0), stages, active, releaseFor(fxId));
      fx.wetOut.connect(out);
      if (fx.inlineDryOut) fx.inlineDryOut.connect(out);
      out.connect(destination);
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

  const applyMixState = (doc: PatchDocument, bpm: number, atTime?: number): void => {
    if (disposed) return;
    currentDoc = doc;
    const t = Number.isFinite(atTime) ? (atTime as number) : (ctx.currentTime || 0);
    const sounds = doc.nodes.filter((n): n is SoundNode => n.kind === 'sound');
    const anySolo = sounds.some((n) => n.solo);
    for (const sound of sounds) {
      const bus = soundBuses.get(sound.id);
      if (!bus) continue;
      const isAudible = !sound.muted && (!anySolo || sound.solo);
      bus.node = sound;
      if (isAudible === bus.isAudible) continue;
      bus.isAudible = isAudible;
      const param = bus.muteGain.gain;
      param.cancelScheduledValues(t);
      param.setValueAtTime(param.value, t);
      param.linearRampToValueAtTime(isAudible ? 1 : 0, t + MIX_RAMP_SEC);
    }
    for (const node of doc.nodes) {
      const fx = node.kind === 'fx' ? fxInstances.get(node.id) : undefined;
      if (fx && node.kind === 'fx' && fx.bypassed !== node.bypassed) {
        fx.updateParams(node.params, node.bypassed, bpm, t);
      }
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
      gates.resetAt(firstId, 0);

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
    applyMixState,
    setActiveStageGate,
    updateStageProgress,
    scheduleChopGate,
    triggerSidechain,
    scheduleOfflineAutomation,
    dispose,
  };
}
