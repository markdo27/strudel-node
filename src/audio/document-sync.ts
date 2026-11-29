// SPDX-License-Identifier: AGPL-3.0-or-later

/** Live edits while playing: the FX graph follows the document without a rebuild when it can. */

import type { PatchDocument } from '../model/schema';
import { analyzeTopology } from '../model/topology';
import type { ChopScheduler } from './chop-scheduler';
import type { FxAudioGraph } from './fx-graph';
import { buildRoutingSignature, mixStateChanged } from './routing-signature';
import type { SequencerTickResult } from './stage-sequencer';

/**
 * Applies sound, FX and mix edits in place (no graph rebuild, no click). Returns true when the
 * drive chop needs rescheduling: its mode, the tempo or the mix state changed.
 */
export function syncFxParams(
  fxGraph: FxAudioGraph,
  prevDoc: PatchDocument,
  doc: PatchDocument,
  bpm: number,
  bpmChanged: boolean,
  nowSec: number,
): boolean {
  const prevById = new Map(prevDoc.nodes.map((n) => [n.id, n]));
  let chopModeOrBpmDirty = bpmChanged;
  // Mute, solo and bypass ramp in place (no graph rebuild, no click).
  if (mixStateChanged(prevDoc, doc)) {
    fxGraph.applyMixState(doc, bpm, nowSec);
    chopModeOrBpmDirty = true;
  }

  for (const node of doc.nodes) {
    if (node.kind === 'sound') {
      const previous = prevById.get(node.id);
      if (previous !== node) fxGraph.updateSoundParams(node, nowSec);
      continue;
    }
    if (node.kind !== 'fx') continue;
    const prevNode = prevById.get(node.id);
    const paramsChanged = !prevNode || prevNode.kind !== 'fx' || prevNode.params !== node.params;
    if (!paramsChanged && !bpmChanged) continue;
    fxGraph.updateFxParam(node.id, node.params, bpm, nowSec);
    const chopModeChanged =
      node.fxType === 'driveChop' &&
      (!prevNode ||
        prevNode.kind !== 'fx' ||
        prevNode.fxType !== 'driveChop' ||
        prevNode.params.chop !== node.params.chop);
    if (chopModeChanged) chopModeOrBpmDirty = true;
  }
  return chopModeOrBpmDirty;
}

export interface GraphSyncInput {
  prevDoc: PatchDocument | null;
  doc: PatchDocument;
  tick: SequencerTickResult;
  bpm: number;
  bpmChanged: boolean;
  nowSec: number;
}

/**
 * A routing change rebuilds the FX graph; anything else updates params in place. Either way
 * the Stage gate follows the tick and the drive chop restarts when it has to.
 */
export function syncGraphToDocument(fxGraph: FxAudioGraph, chop: ChopScheduler, input: GraphSyncInput): void {
  const { prevDoc, doc, tick, bpm, bpmChanged, nowSec } = input;
  const topologyChanged = !prevDoc || buildRoutingSignature(prevDoc) !== buildRoutingSignature(doc);

  if (topologyChanged) {
    fxGraph.syncTopology(doc, analyzeTopology(doc));
    fxGraph.setActiveStageGate(tick.currentStageId, nowSec);
    fxGraph.updateStageProgress(tick.currentStageId, tick.stageProgress01, nowSec);
    chop.restart(fxGraph, doc, nowSec);
    return;
  }
  const chopDirty = syncFxParams(fxGraph, prevDoc, doc, bpm, bpmChanged, nowSec);
  if (tick.stageChanged) {
    fxGraph.setActiveStageGate(tick.currentStageId, nowSec);
    fxGraph.updateStageProgress(tick.currentStageId, tick.stageProgress01, nowSec);
  }
  if (chopDirty) chop.restart(fxGraph, doc, nowSec);
}
