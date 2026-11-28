// SPDX-License-Identifier: AGPL-3.0-or-later

import type { PatchDocument, QuantizeMode, StageNode } from '../model/schema';

export interface SequencerTickResult {
  currentStageId: string;
  stageEntryCycle: number;
  stageBar: number;
  stageBars: number;
  beatInBar: number;
  step16: number;
  stageProgress01: number;
  stageChanged: boolean;
  pendingStageId: string | null;
}

export interface StageSequencerState {
  currentStageId: string;
  stageEntryCycle: number;
  playMode: 'loop' | 'flow';
  pendingStageId: string | null;
  pendingAtCycle: number | null;
}

export interface StageSequencer {
  getState(): StageSequencerState;
  setPlayMode(mode: 'loop' | 'flow'): void;
  queueStageJump(stageId: string, nowCycle: number, quantize: QuantizeMode): void;
  advanceToCycle(cycle: number, doc: PatchDocument): SequencerTickResult;
}

const BOUNDARY_EPSILON = 1e-6;
const QUANTIZE_EPSILON = 1e-9;

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function getOrderedStageData(doc: PatchDocument): {
  orderedStageIds: string[];
  stageNodeById: Map<string, StageNode>;
  orderStageSet: Set<string>;
} {
  const stageNodeById = new Map<string, StageNode>();
  for (const node of doc.nodes) {
    if (node.kind === 'stage') {
      stageNodeById.set(node.id, node);
    }
  }

  const orderedStageIds: string[] = [];
  const orderStageSet = new Set<string>();
  const seen = new Set<string>();

  for (const id of doc.stageOrder) {
    if (stageNodeById.has(id) && !seen.has(id)) {
      orderedStageIds.push(id);
      orderStageSet.add(id);
      seen.add(id);
    }
  }

  for (const id of stageNodeById.keys()) {
    if (!seen.has(id)) {
      orderedStageIds.push(id);
      seen.add(id);
    }
  }

  return { orderedStageIds, stageNodeById, orderStageSet };
}

function safeStageBars(stage: StageNode | undefined): number {
  if (!stage || !Number.isFinite(stage.bars)) return 1;
  return Math.max(1, Math.floor(stage.bars));
}

export function createStageSequencer(
  initialStageId: string,
  initialPlayMode: 'loop' | 'flow',
): StageSequencer {
  let currentStageId = initialStageId;
  let stageEntryCycle = 0;
  let playMode: 'loop' | 'flow' = initialPlayMode;
  let pendingStageId: string | null = null;
  let pendingAtCycle: number | null = null;

  return {
    getState(): StageSequencerState {
      return {
        currentStageId,
        stageEntryCycle,
        playMode,
        pendingStageId,
        pendingAtCycle,
      };
    },

    setPlayMode(mode: 'loop' | 'flow'): void {
      playMode = mode;
    },

    queueStageJump(stageId: string, nowCycle: number, quantize: QuantizeMode): void {
      const safeNow = Number.isFinite(nowCycle) ? Math.max(0, nowCycle) : 0;
      let targetCycle: number;

      if (quantize === 'instant') {
        targetCycle = safeNow;
      } else if (quantize === 'beat') {
        targetCycle = Math.ceil(safeNow * 4 + QUANTIZE_EPSILON) / 4;
      } else {
        const nearestBar = Math.round(safeNow);
        targetCycle =
          Math.abs(safeNow - nearestBar) <= QUANTIZE_EPSILON
            ? nearestBar
            : Math.ceil(safeNow + QUANTIZE_EPSILON);
      }

      pendingStageId = stageId;
      pendingAtCycle = targetCycle;
    },

    advanceToCycle(cycle: number, doc: PatchDocument): SequencerTickResult {
      const safeCycle = Number.isFinite(cycle) ? Math.max(0, cycle) : 0;
      const { orderedStageIds, stageNodeById, orderStageSet } = getOrderedStageData(doc);

      if (orderedStageIds.length === 0) {
        return {
          currentStageId,
          stageEntryCycle,
          stageBar: 0,
          stageBars: 1,
          beatInBar: 0,
          step16: 0,
          stageProgress01: 0,
          stageChanged: false,
          pendingStageId,
        };
      }

      let stageChanged = false;

      // 1. Reconcile deleted or missing active stage immediately
      if (!orderStageSet.has(currentStageId) || !stageNodeById.has(currentStageId)) {
        const editorFallback = doc.transport.activeStageId;
        currentStageId = orderStageSet.has(editorFallback) && stageNodeById.has(editorFallback)
          ? editorFallback
          : orderedStageIds[0];
        stageEntryCycle = Math.floor(safeCycle);
        stageChanged = true;
      }

      // Discard pending jump if its target stage was deleted
      if (pendingStageId !== null && !stageNodeById.has(pendingStageId)) {
        pendingStageId = null;
        pendingAtCycle = null;
      }

      // 2. Apply pending quantized stage jump when target cycle arrives
      if (
        pendingStageId !== null &&
        pendingAtCycle !== null &&
        safeCycle >= pendingAtCycle - BOUNDARY_EPSILON
      ) {
        currentStageId = pendingStageId;
        stageEntryCycle = pendingAtCycle;
        pendingStageId = null;
        pendingAtCycle = null;
        stageChanged = true;
      }

      // 3. Handle end-of-stage loop wrap or flow advance
      let stageBars = safeStageBars(stageNodeById.get(currentStageId));
      let elapsed = Math.max(0, safeCycle - stageEntryCycle);

      if (elapsed >= stageBars - BOUNDARY_EPSILON) {
        if (playMode === 'loop') {
          const wraps = Math.max(1, Math.floor((elapsed + BOUNDARY_EPSILON) / stageBars));
          stageEntryCycle += wraps * stageBars;
        } else {
          const totalSetBars = orderedStageIds.reduce(
            (sum, id) => sum + safeStageBars(stageNodeById.get(id)),
            0,
          );
          if (totalSetBars > 0 && elapsed > totalSetBars * 2) {
            const fullSets = Math.floor((elapsed - totalSetBars) / totalSetBars);
            if (fullSets > 0) {
              stageEntryCycle += fullSets * totalSetBars;
              elapsed = Math.max(0, safeCycle - stageEntryCycle);
            }
          }

          let safetyGuard = orderedStageIds.length * 16;
          while (elapsed >= stageBars - BOUNDARY_EPSILON && safetyGuard > 0) {
            safetyGuard -= 1;
            stageEntryCycle += stageBars;
            const currentIdx = orderedStageIds.indexOf(currentStageId);
            const nextIdx = currentIdx >= 0 ? (currentIdx + 1) % orderedStageIds.length : 0;
            currentStageId = orderedStageIds[nextIdx];
            stageChanged = true;
            stageBars = safeStageBars(stageNodeById.get(currentStageId));
            elapsed = Math.max(0, safeCycle - stageEntryCycle);
          }
        }
      }

      const finalElapsed = Math.max(0, safeCycle - stageEntryCycle);
      const stageProgress01 = clamp01(finalElapsed / stageBars);
      const stageBar = Math.min(
        stageBars - 1,
        Math.max(0, Math.floor(finalElapsed + QUANTIZE_EPSILON) % stageBars),
      );
      const fracCycle = (((safeCycle + QUANTIZE_EPSILON) % 1) + 1) % 1;
      const beatInBar = Math.min(3, Math.max(0, Math.floor(fracCycle * 4)));
      const step16 = Math.min(15, Math.max(0, Math.floor(fracCycle * 16)));

      return {
        currentStageId,
        stageEntryCycle,
        stageBar,
        stageBars,
        beatInBar,
        step16,
        stageProgress01,
        stageChanged,
        pendingStageId,
      };
    },
  };
}
