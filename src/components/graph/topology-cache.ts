import type { PatchDocument } from '../../model/schema';
import { analyzeTopology, type TopologyAnalysis } from '../../model/topology';
import { isLayoutOnlyChange } from './highlight';

let cached: { doc: PatchDocument; topology: TopologyAnalysis } | null = null;

/**
 * Topology for panels outside the canvas (drawer, smart guide). Dragging a card only moves it,
 * so a layout-only change reuses the last analysis instead of walking the graph again.
 */
export function cachedTopology(doc: PatchDocument): TopologyAnalysis {
  if (cached && (cached.doc === doc || isLayoutOnlyChange(cached.doc, doc))) {
    cached = { doc, topology: cached.topology };
    return cached.topology;
  }
  const topology = analyzeTopology(doc);
  cached = { doc, topology };
  return topology;
}
