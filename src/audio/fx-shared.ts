// SPDX-License-Identifier: AGPL-3.0-or-later

import type { FxNode, FxNodeType, TapeDelayFxParams } from '../model/schema';

/** Helpers and the instance contract shared by the FX modules of the graph. */

export const MIN_FREQ_HZ = 20;
export const MAX_FREQ_HZ = 20000;
export const PARAM_SMOOTH_SEC = 0.02;

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function clamp01(value: number): number {
  if (Number.isNaN(value)) return 0;
  if (!Number.isFinite(value)) return value > 0 ? 1 : 0;
  return Math.min(1, Math.max(0, value));
}

export function clampFreq(hz: number, fallback: number): number {
  if (!Number.isFinite(hz) || hz <= 0) return fallback;
  return Math.min(MAX_FREQ_HZ, Math.max(MIN_FREQ_HZ, hz));
}

export function createStereoGain(ctx: BaseAudioContext, initialGain = 1): GainNode {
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

export function safeDisconnect(node: AudioNode | undefined | null): void {
  if (!node) return;
  try {
    node.disconnect();
  } catch {
    // Ignore already-disconnected nodes
  }
}

export function safeStopSource(node: AudioScheduledSourceNode | undefined | null): void {
  if (!node) return;
  try {
    node.stop();
  } catch {
    // Ignore already-stopped sources
  }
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

export function syncFractionToSeconds(sync: TapeDelayFxParams['sync'], bpm: number): number {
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

export interface FxInstance {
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
