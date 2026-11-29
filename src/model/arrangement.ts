import type { FxNode, PatchDocument, SoundNode, StageNode, StudioEdge, StudioNode } from './schema';
import { orderTrackRows } from './track-order';

/**
 * The TRACKS screen reads the patch as a song grid: one row per sound, one column per stage.
 * A cell is on when one of the row's "versions" is wired into that stage. A version is the
 * sound itself (clean) or any FX card downstream of it, so a cell is just a few edges into
 * a stage and the document shape never changes.
 */

export interface TrackVersion {
  /** The card whose output goes into the stage: the sound itself or an FX card after it. */
  tapId: string;
  /** FX names on the way from the sound to this tap; empty for the clean sound. */
  fxLabels: string[];
  clean: boolean;
  /** Another sound also flows through this FX, so turning it on plays both. */
  shared: boolean;
}

export interface TrackRow {
  id: string;
  kind: 'sound' | 'fx';
  label: string;
  /** Sound role (kick, bass...), or 'fx' for an FX card that plays on its own. */
  role: SoundNode['role'] | 'fx';
  muted: boolean;
  solo: boolean;
  versions: TrackVersion[];
}

export interface StageSpan {
  id: string;
  label: string;
  bars: number;
  /** Bars played before this stage when the song flows from the start. */
  startBar: number;
}

type NodeIndex = ReadonlyMap<string, StudioNode>;

function indexNodes(doc: PatchDocument): NodeIndex {
  return new Map(doc.nodes.map((node) => [node.id, node]));
}

function outgoingBySource(edges: readonly StudioEdge[]): ReadonlyMap<string, StudioEdge[]> {
  const map = new Map<string, StudioEdge[]>();
  for (const edge of edges) map.set(edge.source, [...(map.get(edge.source) ?? []), edge]);
  return map;
}

/** Every FX card reachable from `rootId`, nearest first, with the FX names on the way. */
function downstreamFx(rootId: string, nodes: NodeIndex, outgoing: ReadonlyMap<string, StudioEdge[]>): Map<string, string[]> {
  const chains = new Map<string, string[]>();
  const queue: { id: string; labels: string[] }[] = [{ id: rootId, labels: [] }];
  const seen = new Set<string>([rootId]);
  while (queue.length > 0) {
    const current = queue.shift() as { id: string; labels: string[] };
    for (const edge of outgoing.get(current.id) ?? []) {
      const next = nodes.get(edge.target);
      if (!next || next.kind !== 'fx' || seen.has(next.id)) continue;
      seen.add(next.id);
      const labels = [...current.labels, next.label];
      chains.set(next.id, labels);
      queue.push({ id: next.id, labels });
    }
  }
  return chains;
}

/** FX cards that two or more sounds flow through. */
function sharedFxIds(doc: PatchDocument, nodes: NodeIndex, outgoing: ReadonlyMap<string, StudioEdge[]>): ReadonlySet<string> {
  const reach = new Map<string, number>();
  for (const node of doc.nodes) {
    if (node.kind !== 'sound') continue;
    for (const fxId of downstreamFx(node.id, nodes, outgoing).keys()) reach.set(fxId, (reach.get(fxId) ?? 0) + 1);
  }
  return new Set([...reach].filter(([, count]) => count >= 2).map(([id]) => id));
}

function versionsOf(
  root: SoundNode | FxNode,
  nodes: NodeIndex,
  outgoing: ReadonlyMap<string, StudioEdge[]>,
  shared: ReadonlySet<string>,
): TrackVersion[] {
  const clean: TrackVersion = { tapId: root.id, fxLabels: root.kind === 'fx' ? [root.label] : [], clean: root.kind === 'sound', shared: false };
  const chained = [...downstreamFx(root.id, nodes, outgoing)].map(([tapId, labels]): TrackVersion => ({
    tapId,
    fxLabels: root.kind === 'fx' ? [root.label, ...labels] : labels,
    clean: false,
    shared: shared.has(tapId),
  }));
  return [clean, ...chained];
}

function feedsAnyStage(versions: readonly TrackVersion[], doc: PatchDocument, nodes: NodeIndex): boolean {
  const taps = new Set(versions.map((version) => version.tapId));
  return doc.edges.some((edge) => taps.has(edge.source) && nodes.get(edge.target)?.kind === 'stage');
}

/**
 * Rows of the song grid: every sound in canvas order, then FX cards that make sound on their
 * own (a Filter Riser with no input) or already play somewhere without a sound before them.
 */
export function listTrackRows(doc: PatchDocument): TrackRow[] {
  const nodes = indexNodes(doc);
  const outgoing = outgoingBySource(doc.edges);
  const shared = sharedFxIds(doc, nodes, outgoing);
  const fed = new Set(doc.edges.map((edge) => edge.target));

  const soundRows = doc.nodes
    .filter((node): node is SoundNode => node.kind === 'sound')
    .map((sound): TrackRow => ({
      id: sound.id,
      kind: 'sound',
      label: sound.label,
      role: sound.role,
      muted: sound.muted,
      solo: sound.solo,
      versions: versionsOf(sound, nodes, outgoing, shared),
    }));

  const fxRows = doc.nodes
    .filter((node): node is FxNode => node.kind === 'fx' && !fed.has(node.id))
    .map((fx): TrackRow => ({
      id: fx.id,
      kind: 'fx',
      label: fx.label,
      role: 'fx',
      muted: false,
      solo: false,
      versions: versionsOf(fx, nodes, outgoing, shared),
    }))
    .filter((row) => {
      const fx = nodes.get(row.id);
      return (fx?.kind === 'fx' && fx.fxType === 'filterRiser') || feedsAnyStage(row.versions, doc, nodes);
    });

  return orderTrackRows([...soundRows, ...fxRows], doc.trackOrder);
}

/** Which of the row's versions play in this stage right now. */
export function cellTapIds(doc: PatchDocument, row: TrackRow, stageId: string): string[] {
  const taps = new Set(row.versions.map((version) => version.tapId));
  const wired = new Set(doc.edges.filter((edge) => edge.target === stageId && taps.has(edge.source)).map((edge) => edge.source));
  return row.versions.map((version) => version.tapId).filter((tapId) => wired.has(tapId));
}

/**
 * The version a new cell starts with: the one this row uses in the most stages, else clean.
 * A shared FX is never picked by a plain click, since it would bring other sounds in too.
 */
export function preferredTapId(doc: PatchDocument, row: TrackRow): string {
  const counts = new Map<string, number>();
  const taps = new Set(row.versions.map((version) => version.tapId));
  const stageIds = new Set(doc.nodes.filter((node) => node.kind === 'stage').map((node) => node.id));
  for (const edge of doc.edges) {
    if (taps.has(edge.source) && stageIds.has(edge.target)) counts.set(edge.source, (counts.get(edge.source) ?? 0) + 1);
  }
  let best = row.versions[0]?.tapId ?? row.id;
  let bestCount = 0;
  for (const version of row.versions) {
    if (version.shared) continue;
    const count = counts.get(version.tapId) ?? 0;
    if (count > bestCount) {
      best = version.tapId;
      bestCount = count;
    }
  }
  return best;
}

/**
 * New document where exactly `tapIds` of this row feed the stage. Edges from other rows stay,
 * and edges already in place keep their ids. Returns the same document when nothing changes.
 */
export function setCellTaps(
  doc: PatchDocument,
  rowId: string,
  stageId: string,
  tapIds: readonly string[],
  makeEdgeId: (edges: readonly StudioEdge[]) => string,
): PatchDocument {
  const row = listTrackRows(doc).find((candidate) => candidate.id === rowId);
  const stage = doc.nodes.find((node): node is StageNode => node.kind === 'stage' && node.id === stageId);
  if (!row || !stage) return doc;
  const rowTaps = new Set(row.versions.map((version) => version.tapId));
  const wanted = new Set(tapIds.filter((tapId) => rowTaps.has(tapId)));
  const current = new Set(cellTapIds(doc, row, stageId));
  const unchanged = wanted.size === current.size && [...wanted].every((tapId) => current.has(tapId));
  if (unchanged) return doc;

  const kept = doc.edges.filter((edge) => !(edge.target === stageId && rowTaps.has(edge.source) && !wanted.has(edge.source)));
  const edges = [...kept];
  for (const tapId of row.versions.map((version) => version.tapId)) {
    if (!wanted.has(tapId) || current.has(tapId)) continue;
    edges.push({ id: makeEdgeId(edges), source: tapId, target: stageId });
  }
  return { ...doc, edges };
}

/** Stages in song order with where each one starts, plus the total length in bars. */
export function stageSpans(doc: PatchDocument): { spans: StageSpan[]; totalBars: number } {
  const nodes = indexNodes(doc);
  let startBar = 0;
  const spans: StageSpan[] = [];
  for (const id of doc.stageOrder) {
    const stage = nodes.get(id);
    if (!stage || stage.kind !== 'stage') continue;
    spans.push({ id, label: stage.label, bars: stage.bars, startBar });
    startBar += stage.bars;
  }
  return { spans, totalBars: startBar };
}

/** How far along the whole song a point is, 0 to 1, from a stage and the progress inside it. */
export function songPosition01(spans: readonly StageSpan[], totalBars: number, stageId: string, progress01: number): number | null {
  const span = spans.find((candidate) => candidate.id === stageId);
  if (!span || totalBars <= 0) return null;
  const inside = Math.max(0, Math.min(1, progress01)) * span.bars;
  return (span.startBar + inside) / totalBars;
}
