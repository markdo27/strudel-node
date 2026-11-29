// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * What happens when the scheduler fires a hap: superdough plays it, the sound's meter gets
 * the hit, and a kick that drives the sidechain ducks the other sounds.
 */

import type { StrudelHap } from '@strudel/core';
import type { PatchDocument } from '../model/schema';
import type { StrudelBundle } from './audio-boot';
import { clampBpm, errorText } from './engine-helpers';
import type { FxAudioGraph } from './fx-graph';
import { createSoundTypeLookup, hitLevel01, type VoiceMeters } from './voice-meters';

const SIDECHAIN_DEDUP_SEC = 1e-4;
const SIDECHAIN_HISTORY = 24;
const SIDECHAIN_KEEP_SEC = 2;

type HapValue = Record<string, unknown> | undefined;

export interface HapTriggerDeps {
  meters: VoiceMeters;
  isLive(): boolean;
  getContext(): AudioContext | null;
  getDocument(): PatchDocument | null;
  getFxGraph(): FxAudioGraph | null;
  emitError(message: string): void;
}

export interface HapTrigger {
  trigger(bundle: StrudelBundle, hap: StrudelHap, deadline: number, duration: number, cps: number, targetTime: number): void;
  /** Forget recent sidechain hits (on stop). */
  reset(): void;
}

/**
 * The sound a hap belongs to: its `_nodeId` tag, or else the sound on its orbit. Code typed
 * in the CODE panel has no tag, and every sound keeps its own orbit, so meters still work.
 */
export function createHapSoundLookup(): (doc: PatchDocument | null, value: HapValue) => string | null {
  let cachedDoc: PatchDocument | null = null;
  const byOrbit = new Map<number, string>();
  return (doc, value) => {
    if (!value) return null;
    if (typeof value._nodeId === 'string') return value._nodeId;
    if (!doc || typeof value.orbit !== 'number') return null;
    if (cachedDoc !== doc) {
      byOrbit.clear();
      for (const node of doc.nodes) if (node.kind === 'sound') byOrbit.set(node.orbitId, node.id);
      cachedDoc = doc;
    }
    return byOrbit.get(value.orbit) ?? null;
  };
}

function playHap(bundle: StrudelBundle, hap: StrudelHap, deadline: number, duration: number, cps: number, targetTime: number, emitError: (message: string) => void): void {
  try {
    const maybePromise = bundle.webaudio.webaudioOutput(hap, deadline, duration, cps, targetTime);
    if (maybePromise && typeof (maybePromise as Promise<unknown>).catch === 'function') {
      (maybePromise as Promise<unknown>).catch((err: unknown) => emitError(errorText(err)));
    }
  } catch (err) {
    emitError(errorText(err));
  }
}

/** The click and body layers of a kick are part of one hit and must not duck twice. */
function isInternalKickTimbreLayer(value: HapValue): boolean {
  return value !== undefined && (value.s === 'sbd' || (typeof value.cutoff === 'number' && value.cutoff < 300));
}

export function createHapTrigger(deps: HapTriggerDeps): HapTrigger {
  const soundTypeOf = createSoundTypeLookup();
  const soundOf = createHapSoundLookup();
  let recentSidechainTimes: number[] = [];

  const wasSidechainRecentlyTriggered = (fireTime: number): boolean =>
    recentSidechainTimes.some((t) => Math.abs(t - fireTime) < SIDECHAIN_DEDUP_SEC);

  const recordSidechainTime = (fireTime: number): void => {
    recentSidechainTimes = [...recentSidechainTimes, fireTime];
    if (recentSidechainTimes.length > SIDECHAIN_HISTORY) {
      const cutoff = (deps.getContext()?.currentTime ?? fireTime) - SIDECHAIN_KEEP_SEC;
      recentSidechainTimes = recentSidechainTimes.filter((t) => t >= cutoff);
    }
  };

  const duckIfKick = (doc: PatchDocument, nodeId: string, value: HapValue, fireTime: number): void => {
    const fxGraph = deps.getFxGraph();
    if (!doc.meta.autoSidechain || !fxGraph) return;
    const sound = doc.nodes.find((n) => n.id === nodeId);
    if (!sound || sound.kind !== 'sound' || sound.soundType !== 'kick' || !sound.params.sidechainTrigger) return;
    if (isInternalKickTimbreLayer(value) || wasSidechainRecentlyTriggered(fireTime)) return;
    recordSidechainTime(fireTime);
    fxGraph.triggerSidechain(fireTime, clampBpm(doc.meta.bpm));
  };

  return {
    trigger(bundle, hap, deadline, duration, cps, targetTime) {
      if (!deps.isLive()) return;
      playHap(bundle, hap, deadline, duration, cps, targetTime, deps.emitError);

      const value = hap.value as HapValue;
      const doc = deps.getDocument();
      const nodeId = soundOf(doc, value);
      if (!nodeId) return;

      const fireTime = Number.isFinite(targetTime) ? targetTime : (deps.getContext()?.currentTime ?? 0);
      const soundType = soundTypeOf(doc, nodeId);
      deps.meters.recordHit(nodeId, fireTime, hitLevel01(soundType, value));
      if (doc && soundType === 'kick') duckIfKick(doc, nodeId, value, fireTime);
    },
    reset() {
      recentSidechainTimes = [];
    },
  };
}
