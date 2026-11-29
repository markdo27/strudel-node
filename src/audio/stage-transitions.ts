// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * How the live engine changes what it plays on a beat or a Stage boundary: a pattern that
 * plays the old pattern up to a cycle and the new one after it, and where the next Stage
 * change will land.
 */

import type { StrudelPattern } from '@strudel/core';
import type { PatchDocument, StageNode } from '../model/schema';
import type { StageSequencer } from './stage-sequencer';

/** An edit waiting for its beat: the cyclist plays `basePattern` until `switchAtCycle`. */
export interface PendingPatternTransition {
  basePattern: StrudelPattern;
  targetPattern: StrudelPattern;
  switchAtCycle: number;
}

/** The next Stage, compiled ahead of its downbeat so the switch lands on time. */
export interface PrearmedStageTransition {
  stageId: string;
  transitionCycle: number;
  code: string;
  basePattern: StrudelPattern;
  targetPattern: StrudelPattern;
  gateScheduled: boolean;
}

export function createQuantizedTransitionPattern(
  PatternCtor: typeof import('@strudel/core').Pattern,
  basePattern: StrudelPattern,
  targetPattern: StrudelPattern,
  switchAtCycle: number,
): StrudelPattern {
  return new PatternCtor((state) => {
    const begin = state.span.begin.valueOf();
    const end = state.span.end.valueOf();
    if (end <= switchAtCycle) {
      return basePattern.query(state);
    }
    if (begin >= switchAtCycle) {
      return targetPattern.query(state);
    }
    const beforeHaps = basePattern.queryArc(begin, switchAtCycle, state.controls);
    const afterHaps = targetPattern.queryArc(switchAtCycle, end, state.controls);
    return [...beforeHaps, ...afterHaps];
  }) as unknown as StrudelPattern;
}

/** Stage ids in song order, then any Stage the order leaves out. */
function orderedStageIds(doc: PatchDocument, stageById: ReadonlyMap<string, StageNode>): string[] {
  const ordered: string[] = [];
  const seen = new Set<string>();
  for (const id of [...doc.stageOrder, ...stageById.keys()]) {
    if (stageById.has(id) && !seen.has(id)) {
      ordered.push(id);
      seen.add(id);
    }
  }
  return ordered;
}

export function getUpcomingStageTransition(
  sequencer: StageSequencer,
  doc: PatchDocument,
): { nextStageId: string; transitionCycle: number } | null {
  const st = sequencer.getState();
  const stageById = new Map(
    doc.nodes.filter((n): n is StageNode => n.kind === 'stage').map((n) => [n.id, n]),
  );

  if (st.pendingStageId !== null && st.pendingAtCycle !== null && stageById.has(st.pendingStageId)) {
    return {
      nextStageId: st.pendingStageId,
      transitionCycle: st.pendingAtCycle,
    };
  }

  if (st.playMode !== 'flow') {
    return null;
  }

  const ordered = orderedStageIds(doc, stageById);
  if (ordered.length === 0) {
    return null;
  }

  const currentStage = stageById.get(st.currentStageId);
  const currentBars =
    currentStage && Number.isFinite(currentStage.bars)
      ? Math.max(1, Math.floor(currentStage.bars))
      : 1;
  const idx = ordered.indexOf(st.currentStageId);
  const nextIdx = idx >= 0 ? (idx + 1) % ordered.length : 0;

  return {
    nextStageId: ordered[nextIdx],
    transitionCycle: st.stageEntryCycle + currentBars,
  };
}

/**
 * When the Stage gate for a pre-armed transition should open, in AudioContext seconds, or
 * null while the downbeat is still more than a quarter second away.
 */
export function transitionGateTime(
  transitionCycle: number,
  bpm: number,
  nowCycle: number,
  nowSec: number,
  schedulerLatencySec: number,
): number | null {
  const cps = bpm / 60 / 4;
  const remainingSec = (transitionCycle - nowCycle) / cps;
  if (!(remainingSec <= 0.25)) return null;
  const latencyOffset = Math.max(0, schedulerLatencySec - 0.05);
  return Math.max(nowSec, nowSec + Math.max(0, remainingSec) + latencyOffset - 0.004);
}
