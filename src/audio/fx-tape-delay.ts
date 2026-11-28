// SPDX-License-Identifier: AGPL-3.0-or-later

import type { FxNode, TapeDelayFxParams } from '../model/schema';
import {
  PARAM_SMOOTH_SEC,
  clamp01,
  computeAutoSendDryGain,
  createStereoGain,
  safeDisconnect,
  syncFractionToSeconds,
  type FxInstance,
} from './fx-shared';

/**
 * Echoes are high-passed before they bounce, so everything under about 150 Hz stays in the
 * dry, centred signal and the stereo echoes never smear the kick and bass.
 */
export const TAPE_DELAY_ECHO_HPF_HZ = 160;
/** Each echo lands mostly on its own side; a little crossfeed keeps headphones comfortable. */
export const TAPE_DELAY_CROSSFEED = 0.22;
const MAX_FEEDBACK = 0.85;

function createMonoGain(ctx: BaseAudioContext): GainNode {
  const node = ctx.createGain();
  try {
    node.channelCount = 1;
    node.channelCountMode = 'explicit';
    node.channelInterpretation = 'speakers';
  } catch {
    // Ignore read-only channel fields in minimal mocks
  }
  return node;
}

/**
 * Ping-pong tape delay. The input is summed to mono and high-passed, then bounces between two
 * delay lines: the first echo lands left, the next right, and so on. Each pass darkens through
 * its own low-pass, like the single-line delay it replaces, so the decay per echo is unchanged.
 * Without a ChannelMerger (minimal test contexts) both sides sum into the wet bus.
 */
export function createTapeDelayFxInstance(
  ctx: BaseAudioContext,
  node: FxNode & { fxType: 'tapeDelay' },
  bpm: number,
  isAutoSendGlobal: boolean,
): FxInstance {
  const input = createStereoGain(ctx, 1);
  const dryGain = createStereoGain(ctx, 1);
  const monoSum = createMonoGain(ctx);
  const echoHpf = ctx.createBiquadFilter();
  echoHpf.type = 'highpass';
  echoHpf.frequency.value = TAPE_DELAY_ECHO_HPF_HZ;
  echoHpf.Q.value = 0.707;

  const delayLeft = ctx.createDelay(4.0);
  const delayRight = ctx.createDelay(4.0);
  const darkLeft = ctx.createBiquadFilter();
  const darkRight = ctx.createBiquadFilter();
  for (const lp of [darkLeft, darkRight]) {
    lp.type = 'lowpass';
    lp.Q.value = 0.707;
  }
  const feedLeftToRight = createStereoGain(ctx, 0);
  const feedRightToLeft = createStereoGain(ctx, 0);
  const wetGain = createStereoGain(ctx, 0);
  const combinedOut = createStereoGain(ctx, 1);

  input.connect(monoSum);
  monoSum.connect(echoHpf);
  echoHpf.connect(delayLeft);
  delayLeft.connect(darkLeft);
  darkLeft.connect(feedLeftToRight);
  feedLeftToRight.connect(delayRight);
  delayRight.connect(darkRight);
  darkRight.connect(feedRightToLeft);
  feedRightToLeft.connect(delayLeft);

  const sideGains: GainNode[] = [];
  const merger = typeof ctx.createChannelMerger === 'function' ? ctx.createChannelMerger(2) : null;
  if (merger) {
    const route = (source: AudioNode, channel: 0 | 1, level: number): void => {
      const g = ctx.createGain();
      g.gain.value = level;
      source.connect(g);
      g.connect(merger, 0, channel);
      sideGains.push(g);
    };
    route(darkLeft, 0, 1);
    route(darkLeft, 1, TAPE_DELAY_CROSSFEED);
    route(darkRight, 1, 1);
    route(darkRight, 0, TAPE_DELAY_CROSSFEED);
    merger.connect(wetGain);
  } else {
    darkLeft.connect(wetGain);
    darkRight.connect(wetGain);
  }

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
      for (const n of [input, dryGain, monoSum, echoHpf, delayLeft, delayRight, darkLeft, darkRight,
        feedLeftToRight, feedRightToLeft, wetGain, combinedOut, ...sideGains]) {
        safeDisconnect(n);
      }
      safeDisconnect(merger);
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
    const feedback = Math.min(MAX_FEEDBACK, Math.max(0, clamp01(next.echoes) * MAX_FEEDBACK));
    const darknessHz = 9000 * Math.pow(650 / 9000, clamp01(next.darkness));
    const mix = clamp01(next.mix);
    const wetLevel = bypassed ? 0 : mix;
    const dryLevel = bypassed
      ? instance.isAutoSendGlobal
        ? 0
        : 1
      : computeAutoSendDryGain('tapeDelay', true, instance.isAutoSendGlobal) * (1 - mix);

    const t = Number.isFinite(atTime) ? (atTime as number) : (ctx.currentTime || 0);
    const set = (param: AudioParam, value: number): void => {
      if (immediate) param.value = value;
      else param.setTargetAtTime(value, t, PARAM_SMOOTH_SEC);
    };
    set(delayLeft.delayTime, delayTimeSec);
    set(delayRight.delayTime, delayTimeSec);
    set(feedLeftToRight.gain, feedback);
    set(feedRightToLeft.gain, feedback);
    set(darkLeft.frequency, darknessHz);
    set(darkRight.frequency, darknessHz);
    set(wetGain.gain, wetLevel);
    set(dryGain.gain, dryLevel);
  };

  applyParams(node.params, node.bypassed, bpm, 0, true);
  return instance;
}
