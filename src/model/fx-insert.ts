import type { PatchDocument, StudioEdge } from './schema';
import { stagesReachedFrom } from './stage-reach';

/**
 * The SOUND screen hides the stages, so wiring a card into an FX card has to keep the music
 * where it was. Once `sourceId -> fxId` is in place and the FX plays in no stage yet, the FX
 * takes over every stage the source fed directly: the sound keeps playing in the same parts of
 * the song, now through the FX. An FX that already plays somewhere, itself or through FX
 * after it, is left alone.
 */
export function routeStagesThroughFx(
  doc: PatchDocument,
  sourceId: string,
  fxId: string,
  makeEdgeId: (edges: readonly StudioEdge[]) => string,
): PatchDocument {
  const fx = doc.nodes.find((node) => node.id === fxId);
  if (!fx || fx.kind !== 'fx') return doc;
  if (!doc.edges.some((edge) => edge.source === sourceId && edge.target === fxId)) return doc;

  // Already plays somewhere, itself or through an FX after it: leave the song alone.
  if (stagesReachedFrom(doc, fxId).size > 0) return doc;
  const stageIds = new Set(doc.nodes.filter((node) => node.kind === 'stage').map((node) => node.id));
  const direct = doc.edges.filter((edge) => edge.source === sourceId && stageIds.has(edge.target));
  if (direct.length === 0) return doc;

  const movedIds = new Set(direct.map((edge) => edge.id));
  const edges = doc.edges.filter((edge) => !movedIds.has(edge.id));
  for (const edge of direct) edges.push({ id: makeEdgeId(edges), source: fxId, target: edge.target });
  return { ...doc, edges };
}
