// SPDX-License-Identifier: AGPL-3.0-or-later
import { getAudibleSoundIds } from '../compiler/strudel-compiler';
import type { PatchDocument, StageNode } from '../model/schema';
import { analyzeTopology, type TopologyAnalysis } from '../model/topology';
import type { StageMarker } from './midi-writer';

export interface ExportStemPlan {
  id: string;
  name: string;
  kind: 'sound' | 'fx';
  soundNodeIds: string[];
  fxNodeIds: string[];
  /** Each terminal signal-to-Stage edge belongs to exactly one stem. */
  outputEdgeIds: string[];
}
export function arrangementTiming(doc: PatchDocument): { totalBars: number; markers: StageMarker[] } {
  const byId = new Map(doc.nodes.map(n => [n.id, n]));
  let totalBars = 0;
  const markers: StageMarker[] = [];
  for (const id of doc.stageOrder) {
    const stage = byId.get(id) as StageNode;
    if (stage?.kind !== 'stage') continue;
    markers.push({ name: stage.label, beat: totalBars * 4 }); totalBars += stage.bars;
  }
  return { totalBars, markers };
}

/**
 * Partition terminal outputs, keeping fan-in nonlinear effects together. Direct sound branches
 * stay on their instrument stem; shared FX and their downstream branches get a separate stem.
 * Original AUTO SEND flags survive partitioning, so dropping the direct branch never adds dry.
 */
export function planExportStems(doc: PatchDocument): ExportStemPlan[] {
  const topology = analyzeTopology(doc), audible = getAudibleSoundIds(doc), byId = new Map(doc.nodes.map(n => [n.id, n]));
  const specialFx = new Set(topology.sharedFxIds);
  for (const node of doc.nodes) if (node.kind === 'fx' && node.fxType === 'filterRiser' && !node.bypassed && node.params.noiseLift > 0) specialFx.add(node.id);
  const outputs = doc.edges.filter(edge => byId.get(edge.target)?.kind === 'stage').map(edge => {
    const paths = (topology.pathsByStage[edge.target] ?? []).filter(path => (path.fxChainIds.at(-1) ?? path.soundNodeId) === edge.source);
    const sounds = new Set(paths.flatMap(path => path.soundNodeId && audible.has(path.soundNodeId) ? [path.soundNodeId] : []));
    const fx = new Set(paths.flatMap(path => path.fxChainIds));
    const shared = new Set([...fx].filter(id => specialFx.has(id)));
    const noise = [...fx].some(id => { const n = byId.get(id); return n?.kind === 'fx' && n.fxType === 'filterRiser' && !n.bypassed && n.params.noiseLift > 0; });
    return { edge, sounds, fx, shared, noise };
  }).filter(output => output.sounds.size > 0 || output.noise);
  const parents = outputs.map((_, i) => i);
  const find = (i: number): number => parents[i] === i ? i : (parents[i] = find(parents[i]));
  for (let a = 0; a < outputs.length; a++) for (let b = a + 1; b < outputs.length; b++) {
    const x = outputs[a], y = outputs[b];
    const sameShared = [...x.shared].some(id => y.shared.has(id));
    const sameInstrument = x.shared.size === 0 && y.shared.size === 0 && x.sounds.size === 1 && y.sounds.size === 1 && [...x.sounds][0] === [...y.sounds][0];
    if (sameShared || sameInstrument) parents[find(b)] = find(a);
  }
  const groups = new Map<number, ExportStemPlan>();
  outputs.forEach((output, index) => {
    const key = find(index);
    let group = groups.get(key);
    if (!group) {
      const fx = output.shared.size > 0 || output.sounds.size !== 1;
      const originId = fx ? [...output.shared][0] ?? output.edge.source : [...output.sounds][0];
      const origin = byId.get(originId);
      group = { id: originId, name: `${fx ? 'FX ' : ''}${origin?.label ?? 'Sound'}`, kind: fx ? 'fx' : 'sound', soundNodeIds: [], fxNodeIds: [], outputEdgeIds: [] };
      groups.set(key, group);
    }
    group.outputEdgeIds.push(output.edge.id);
    group.soundNodeIds = [...new Set([...group.soundNodeIds, ...output.sounds])];
    group.fxNodeIds = [...new Set([...group.fxNodeIds, ...output.fx])];
  });
  return [...groups.values()];
}

export function stemTopology(doc: PatchDocument, original: TopologyAnalysis, stem: ExportStemPlan): TopologyAnalysis {
  const outputs = new Set(stem.outputEdgeIds.map(id => { const edge = doc.edges.find(e => e.id === id)!; return `${edge.source}\0${edge.target}`; }));
  const pathsByStage = Object.fromEntries(Object.entries(original.pathsByStage).map(([stage, paths]) => [stage,
    paths.filter(path => outputs.has(`${path.fxChainIds.at(-1) ?? path.soundNodeId}\0${stage}`)),
  ]));
  return { ...original, pathsByStage };
}
