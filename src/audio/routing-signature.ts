// SPDX-License-Identifier: AGPL-3.0-or-later

import type { FxNode, PatchDocument, SoundNode } from '../model/schema';

/**
 * What the audio graph is wired from. A change here rebuilds the FX graph, so it holds only
 * structure: cables, node types, orbits, Stage order and auto sidechain. Mute, solo and FX
 * bypass are mix state; the live graph ramps those in place instead of rebuilding.
 */
export function buildRoutingSignature(doc: PatchDocument): string {
  const edgePart = doc.edges
    .map((e) => `${e.source}->${e.target}`)
    .sort()
    .join(';');
  const soundPart = doc.nodes
    .filter((n): n is SoundNode => n.kind === 'sound')
    .map((n) => `${n.id}:${n.soundType}:${n.orbitId}`)
    .sort()
    .join(';');
  const fxPart = doc.nodes
    .filter((n): n is FxNode => n.kind === 'fx')
    .map((n) => `${n.id}:${n.fxType}`)
    .sort()
    .join(';');
  const stagePart = doc.stageOrder.join(',');
  return `${doc.meta.autoSidechain ? 1 : 0}|${stagePart}|${soundPart}|${fxPart}|${edgePart}`;
}

/** Whether a mute, solo or bypass flag differs between two documents. */
export function mixStateChanged(prev: PatchDocument, next: PatchDocument): boolean {
  const flags = (doc: PatchDocument): string =>
    doc.nodes
      .map((n) =>
        n.kind === 'sound'
          ? `${n.id}:${n.muted ? 1 : 0}${n.solo ? 1 : 0}`
          : n.kind === 'fx'
            ? `${n.id}:${n.bypassed ? 1 : 0}`
            : '',
      )
      .filter(Boolean)
      .sort()
      .join(';');
  return flags(prev) !== flags(next);
}
