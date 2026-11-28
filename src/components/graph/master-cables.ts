import type { PatchDocument } from '../../model/schema';

/**
 * Display-only cables into MASTER OUT. Every sound feeds the mix in the end, so the canvas
 * draws a faint cable from each sound that has no cable into an FX card, and from each wired
 * FX at the end of its chain. They never enter `doc.edges`, so they are never saved.
 */
export const MASTER_CABLE_PREFIX = 'to-master:';

export interface MasterCable {
  id: string;
  source: string;
  target: string;
}

export function masterCableId(sourceId: string): string {
  return `${MASTER_CABLE_PREFIX}${sourceId}`;
}

export function isMasterCableId(edgeId: string | null | undefined): boolean {
  return !!edgeId && edgeId.startsWith(MASTER_CABLE_PREFIX);
}

/** The source card of a cable into master, or null when the id is a real cable. */
export function masterCableSource(edgeId: string): string | null {
  return isMasterCableId(edgeId) ? edgeId.slice(MASTER_CABLE_PREFIX.length) : null;
}

export function masterCables(doc: PatchDocument): MasterCable[] {
  const master = doc.nodes.find((node) => node.kind === 'master');
  if (!master) return [];
  const fxIds = new Set(doc.nodes.filter((node) => node.kind === 'fx').map((node) => node.id));
  const feedsFx = new Set(doc.edges.filter((edge) => fxIds.has(edge.target)).map((edge) => edge.source));
  const wired = new Set(doc.edges.flatMap((edge) => [edge.source, edge.target]));
  return doc.nodes
    .filter((node) => (node.kind === 'sound' || (node.kind === 'fx' && wired.has(node.id))) && !feedsFx.has(node.id))
    .map((node) => ({ id: masterCableId(node.id), source: node.id, target: master.id }));
}
