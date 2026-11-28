// SPDX-License-Identifier: AGPL-3.0-or-later

import { compileStageForLive, type CompiledStagePlan } from '../compiler/strudel-compiler';
import type { PatchDocument } from '../model/schema';

type CompileStage = (doc: PatchDocument, stageId: string, stageEntryCycle?: number) => CompiledStagePlan;

const MAX_PLANS_PER_DOC = 16;

/**
 * Memoised stage compile. Documents are immutable (every edit makes a new object), so the
 * document itself is the revision key: the cache lives in a WeakMap and goes away with it.
 * Inside one document a plan is keyed by Stage id and entry cycle.
 */
export function createStagePlanCache(compile: CompileStage = compileStageForLive): CompileStage {
  const byDoc = new WeakMap<PatchDocument, Map<string, CompiledStagePlan>>();
  return (doc, stageId, stageEntryCycle = 0) => {
    let plans = byDoc.get(doc);
    if (!plans) {
      plans = new Map();
      byDoc.set(doc, plans);
    }
    const key = `${stageId}|${stageEntryCycle}`;
    const hit = plans.get(key);
    if (hit) return hit;
    const plan = compile(doc, stageId, stageEntryCycle);
    if (plans.size >= MAX_PLANS_PER_DOC) {
      const oldest = plans.keys().next().value;
      if (oldest !== undefined) plans.delete(oldest);
    }
    plans.set(key, plan);
    return plan;
  };
}
