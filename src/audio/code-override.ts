// SPDX-License-Identifier: AGPL-3.0-or-later

import type { CompiledStagePlan } from '../compiler/strudel-compiler';
import type { PatchDocument } from '../model/schema';

/**
 * Custom code from the CODE panel that plays in place of a part's compiled nodes.
 * Keyed by part (Stage) id, so the song and loop modes keep working: other parts still play
 * from the nodes, and the edited part goes through the same transitions and prearm as before.
 * Nothing here touches the document; edits never change the nodes.
 */

type CompileStage = (doc: PatchDocument, stageId: string, stageEntryCycle?: number) => CompiledStagePlan;
type Listener = () => void;

export type CodeOverrides = ReadonlyMap<string, string>;

const CYCLE_DECIMALS = 6;

/** Drop a trailing `;` and blank space: the code becomes one expression inside parentheses. */
export function normalizeOverrideCode(code: string): string {
  return code.trim().replace(/;+\s*$/u, '').trim();
}

function fmtCycle(cycle: number): string {
  return String(Number(cycle.toFixed(CYCLE_DECIMALS)));
}

/** The code the engine evaluates: wrapped so `.late()` applies to the whole pattern. */
export function overrideExpression(code: string, stageEntryCycle = 0): string {
  const body = `(${normalizeOverrideCode(code)}\n)`;
  return Number.isFinite(stageEntryCycle) && stageEntryCycle > 0 ? `${body}.late(${fmtCycle(stageEntryCycle)})` : body;
}

export interface CodeOverrideStore {
  get(stageId: string): string | undefined;
  /** Every override, a fresh read-only snapshot. */
  all(): CodeOverrides;
  set(stageId: string, code: string): void;
  clear(stageId: string): void;
  clearAll(): void;
  subscribe(listener: Listener): () => void;
}

export function createCodeOverrideStore(): CodeOverrideStore {
  let overrides: CodeOverrides = new Map();
  const listeners = new Set<Listener>();
  const replace = (next: CodeOverrides) => {
    overrides = next;
    listeners.forEach((listener) => listener());
  };
  return {
    get: (stageId) => overrides.get(stageId),
    all: () => overrides,
    set(stageId, code) {
      const normalized = normalizeOverrideCode(code);
      if (!stageId || !normalized || overrides.get(stageId) === normalized) return;
      replace(new Map([...overrides, [stageId, normalized]]));
    },
    clear(stageId) {
      if (!overrides.has(stageId)) return;
      replace(new Map([...overrides].filter(([id]) => id !== stageId)));
    },
    clearAll() {
      if (overrides.size > 0) replace(new Map());
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/**
 * Wrap a stage compile so a part with custom code returns that code instead. The FX gates and
 * meters still follow the part's own sounds (`activeSoundIds`): each sound keeps its `.orbit()`,
 * and the engine finds the sound by orbit when the code has no `_nodeId` tag.
 * The wrapper reads the store on every call, so it sits outside any document-keyed cache.
 */
export function withCodeOverride(compile: CompileStage, store: CodeOverrideStore): CompileStage {
  return (doc, stageId, stageEntryCycle = 0) => {
    const plan = compile(doc, stageId, stageEntryCycle);
    const custom = store.get(stageId);
    if (custom === undefined || plan.bars <= 0) return plan;
    return { ...plan, code: overrideExpression(custom, stageEntryCycle), isSilent: false };
  };
}

/** The one store the live engine and the CODE panel share. */
export const codeOverrides: CodeOverrideStore = createCodeOverrideStore();
