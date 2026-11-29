// SPDX-License-Identifier: AGPL-3.0-or-later

/** Pure helpers for the live engine: tempo and gain from the document, and UI frames. */

import type { MasterNode, PatchDocument } from '../model/schema';
import type { LiveVisualFrame } from './live-engine-types';
import type { MasterLevels } from './master-bus';
import type { SequencerTickResult } from './stage-sequencer';

/** The orbit a preset preview plays on: straight to the preview gate, past the FX graph. */
export const PREVIEW_ORBIT_ID = 9999;
export const PATTERN_EDIT_DEBOUNCE_MS = 40;

export function clampBpm(bpm: number): number {
  if (!Number.isFinite(bpm)) return 132;
  return Math.min(240, Math.max(40, bpm));
}

export function getMasterGainFromDoc(doc: PatchDocument): number {
  const master = doc.nodes.find((n): n is MasterNode => n.kind === 'master');
  if (!master || !Number.isFinite(master.gain)) return 1;
  return Math.min(2, Math.max(0, master.gain));
}

export function resolveInitialStageId(doc: PatchDocument): string {
  const validIds = new Set(
    doc.nodes.filter((n) => n.kind === 'stage').map((n) => n.id),
  );
  if (validIds.has(doc.transport.activeStageId)) {
    return doc.transport.activeStageId;
  }
  for (const id of doc.stageOrder) {
    if (validIds.has(id)) return id;
  }
  return Array.from(validIds)[0] ?? doc.transport.activeStageId;
}

export function isRigReplaced(prev: PatchDocument | null, next: PatchDocument): boolean {
  if (!prev) return false;
  const prevSoundIds = new Set(
    prev.nodes.filter((n) => n.kind === 'sound').map((n) => n.id),
  );
  const nextSoundIds = new Set(
    next.nodes.filter((n) => n.kind === 'sound').map((n) => n.id),
  );
  if (prevSoundIds.size === 0 && nextSoundIds.size === 0) {
    return prev.meta.name !== next.meta.name;
  }
  if (prevSoundIds.size > 0 && nextSoundIds.size === 0) {
    return true;
  }
  if (prevSoundIds.size === 0 && nextSoundIds.size > 0) {
    return prev.meta.name !== next.meta.name;
  }
  const hasOverlap = Array.from(nextSoundIds).some((id) => prevSoundIds.has(id));
  return !hasOverlap;
}

export function hasActiveDriveChop(doc: PatchDocument): boolean {
  return doc.nodes.some(
    (n) =>
      n.kind === 'fx' &&
      n.fxType === 'driveChop' &&
      !n.bypassed &&
      n.params.chop !== 'off',
  );
}

export function emptyMasterLevels(): MasterLevels {
  return {
    peakL: 0,
    peakR: 0,
    waveform: new Float32Array(256),
  };
}

export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

interface MeterRecords {
  readonly pulses: Readonly<Record<string, number>>;
  readonly levels: Readonly<Record<string, number>>;
}

/** One UI frame while playing. Pulses and levels are copied, so listeners may keep them. */
export function playingFrame(tick: SequencerTickResult, meters: MeterRecords, masterLevels: MasterLevels): LiveVisualFrame {
  return {
    playing: true,
    currentStageId: tick.currentStageId,
    pendingStageId: tick.pendingStageId,
    barInStage: tick.stageBar,
    stageBars: tick.stageBars,
    beatInBar: tick.beatInBar,
    step16: tick.step16,
    stageProgress01: tick.stageProgress01,
    activeVoicePulses: { ...meters.pulses },
    levels: { ...meters.levels },
    masterLevels,
  };
}

/** The frame sent once on stop: the Stage stays shown, everything else rests at zero. */
export function stoppedFrame(doc: PatchDocument | null, stageId: string, masterLevels: MasterLevels): LiveVisualFrame {
  const stageNode = doc?.nodes.find((n) => n.kind === 'stage' && n.id === stageId);
  const stageBars = stageNode && stageNode.kind === 'stage' ? Math.max(1, stageNode.bars) : 16;
  return {
    playing: false,
    currentStageId: stageId,
    pendingStageId: null,
    barInStage: 0,
    stageBars,
    beatInBar: 0,
    step16: 0,
    stageProgress01: 0,
    activeVoicePulses: {},
    levels: {},
    masterLevels,
  };
}
