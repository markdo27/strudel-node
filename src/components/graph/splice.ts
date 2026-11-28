import type { PatchDocument, StudioEdge } from '../../model/schema';
import { canConnect } from '../../model/topology';

/** dataTransfer type the preset drawer (Task 9) uses when a preset card is dragged onto the canvas. */
export const PRESET_DRAG_MIME = 'application/x-strudel-preset';

/** How close (in canvas units) a dragged FX card must come to a cable to splice into it. */
export const SPLICE_DISTANCE = 40;

/** Matches the React Flow default bezier curvature so hit tests follow the drawn cable. */
const CABLE_CURVATURE = 0.25;
const CABLE_SAMPLES = 32;

export interface Point {
  x: number;
  y: number;
}

export interface CableGeometry {
  id: string;
  source: Point;
  target: Point;
}

export type SplicePlan = { ok: true; doc: PatchDocument } | { ok: false; reason: string };

function controlOffset(distance: number): number {
  return distance >= 0 ? 0.5 * distance : CABLE_CURVATURE * 25 * Math.sqrt(-distance);
}

/** Point on a left-to-right cable (source handle on the right, target handle on the left). */
export function cablePointAt(source: Point, target: Point, t: number): Point {
  const offset = controlOffset(target.x - source.x);
  const c1 = { x: source.x + offset, y: source.y };
  const c2 = { x: target.x - offset, y: target.y };
  const u = 1 - t;
  return {
    x: u * u * u * source.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * target.x,
    y: u * u * u * source.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * target.y,
  };
}

function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function distanceToCable(point: Point, source: Point, target: Point): number {
  let best = Number.POSITIVE_INFINITY;
  let prev = source;
  for (let i = 1; i <= CABLE_SAMPLES; i++) {
    const next = cablePointAt(source, target, i / CABLE_SAMPLES);
    best = Math.min(best, distanceToSegment(point, prev, next));
    prev = next;
  }
  return best;
}

export function findNearestCable(
  point: Point,
  cables: readonly CableGeometry[],
  threshold: number = SPLICE_DISTANCE,
): string | null {
  let bestId: string | null = null;
  let bestDistance = threshold;
  for (const cable of cables) {
    const distance = distanceToCable(point, cable.source, cable.target);
    if (distance <= bestDistance) {
      bestDistance = distance;
      bestId = cable.id;
    }
  }
  return bestId;
}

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
