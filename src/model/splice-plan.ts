import type { PatchDocument, StudioEdge } from './schema';
import { canConnect } from './topology';

export type SplicePlan = { ok: true; doc: PatchDocument } | { ok: false; reason: string };

/** An FX card with no cables at all, which makes it a candidate for drag-to-splice. */
export function isUnwiredFx(doc: PatchDocument, nodeId: string): boolean {
  const node = doc.nodes.find((n) => n.id === nodeId);
  if (!node || node.kind !== 'fx') return false;
  return !doc.edges.some((e) => e.source === nodeId || e.target === nodeId);
}

function uniqueEdgeId(edges: readonly StudioEdge[], seed: string): string {
  const taken = new Set(edges.map((e) => e.id));
  let counter = 1;
  let candidate = `edge-${seed}-${counter}`;
  while (taken.has(candidate)) {
    counter += 1;
    candidate = `edge-${seed}-${counter}`;
  }
  return candidate;
}

/**
 * Rewire `source -> target` into `source -> fx -> target` for an FX card already on the canvas.
 * Pure: returns the next document, or the readable reason the splice is not allowed.
 */
export function planExistingFxSplice(doc: PatchDocument, edgeId: string, fxNodeId: string): SplicePlan {
  const edge = doc.edges.find((e) => e.id === edgeId);
  if (!edge) return { ok: false, reason: 'That cable is no longer there.' };
  if (!isUnwiredFx(doc, fxNodeId)) {
    return { ok: false, reason: 'Only a free FX card (no cables yet) can be dropped onto a cable.' };
  }

  const withoutEdge: PatchDocument = { ...doc, edges: doc.edges.filter((e) => e.id !== edgeId) };
  const first = canConnect(withoutEdge, edge.source, fxNodeId);
  if (!first.valid) return { ok: false, reason: first.reason ?? 'That FX cannot go on this cable.' };

  const inEdge: StudioEdge = { id: uniqueEdgeId(withoutEdge.edges, 'splice'), source: edge.source, target: fxNodeId };
  const withInEdge: PatchDocument = { ...withoutEdge, edges: [...withoutEdge.edges, inEdge] };
  const second = canConnect(withInEdge, fxNodeId, edge.target);
  if (!second.valid) return { ok: false, reason: second.reason ?? 'That FX cannot go on this cable.' };

  const outEdge: StudioEdge = { id: uniqueEdgeId(withInEdge.edges, 'splice'), source: fxNodeId, target: edge.target };
  return { ok: true, doc: { ...withInEdge, edges: [...withInEdge.edges, outEdge] } };
}
