import type { FxNode, FxNodeType, MusicalRole, PatchDocument, SoundNode, StudioEdge, StudioNode } from './schema';

export interface ResolvedStagePath {
  stageId: string;
  soundNodeId: string | null;
  fxChainIds: string[];
  autoSendFxIds: ReadonlySet<string>;
}

export interface TopologyAnalysis {
  pathsByStage: Record<string, ResolvedStagePath[]>;
  sharedFxIds: ReadonlySet<string>;
  standaloneFxByStage: Record<string, string[]>;
  stageEnergy: Record<string, number>;
  stageRoles: Record<string, ReadonlySet<MusicalRole | 'tension'>>;
  activeNodeIdsForStage(stageId: string): ReadonlySet<string>;
  activeEdgeIdsForStage(stageId: string): ReadonlySet<string>;
}

const SEND_ELIGIBLE_FX_TYPES = new Set<FxNodeType>(['hallSpace', 'tapeDelay', 'rumble']);

export function canConnect(
  doc: PatchDocument,
  sourceId: string,
  targetId: string,
): { valid: boolean; reason?: string } {
  if (sourceId === targetId) {
    return { valid: false, reason: 'Cannot connect a node to itself' };
  }

  const nodeById = new Map<string, StudioNode>(doc.nodes.map((n) => [n.id, n]));
  const sourceNode = nodeById.get(sourceId);
  const targetNode = nodeById.get(targetId);

  if (!sourceNode || !targetNode) {
    return { valid: false, reason: 'Source or target node does not exist' };
  }

  if (sourceNode.kind === 'stage' || sourceNode.kind === 'master') {
    return { valid: false, reason: `${sourceNode.kind} nodes cannot be connection sources` };
  }

  if (targetNode.kind === 'sound' || targetNode.kind === 'master') {
    return { valid: false, reason: `${targetNode.kind} nodes cannot be connection targets` };
  }

  const duplicate = doc.edges.some((e) => e.source === sourceId && e.target === targetId);
  if (duplicate) {
    return { valid: false, reason: 'Connection already exists' };
  }

  // Directed cycle guard: if sourceId is reachable from targetId, adding sourceId -> targetId creates a cycle.
  const outgoing = new Map<string, string[]>();
  for (const edge of doc.edges) {
    let list = outgoing.get(edge.source);
    if (!list) {
      list = [];
      outgoing.set(edge.source, list);
    }
    list.push(edge.target);
  }

  const visited = new Set<string>();
  const queue: string[] = [targetId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current === sourceId) {
      return { valid: false, reason: 'Connection would introduce a directed cycle' };
    }
    if (visited.has(current)) continue;
    visited.add(current);
    const nexts = outgoing.get(current);
    if (nexts) {
      for (const nextId of nexts) {
        if (!visited.has(nextId)) {
          queue.push(nextId);
        }
      }
    }
  }

  return { valid: true };
}

export function analyzeTopology(doc: PatchDocument): TopologyAnalysis {
  const nodeById = new Map<string, StudioNode>(doc.nodes.map((n) => [n.id, n]));
  const incomingEdges = new Map<string, StudioEdge[]>();
  const outgoingEdges = new Map<string, StudioEdge[]>();

  for (const edge of doc.edges) {
    if (!nodeById.has(edge.source) || !nodeById.has(edge.target)) continue;
    let inc = incomingEdges.get(edge.target);
    if (!inc) {
      inc = [];
      incomingEdges.set(edge.target, inc);
    }
    inc.push(edge);

    let out = outgoingEdges.get(edge.source);
    if (!out) {
      out = [];
      outgoingEdges.set(edge.source, out);
    }
    out.push(edge);
  }

  // 1. Fan-in detection across the graph: FX reachable from >= 2 distinct Sound Nodes.
  const fxReachingSounds = new Map<string, Set<string>>();
  for (const node of doc.nodes) {
    if (node.kind !== 'sound') continue;
    const visited = new Set<string>([node.id]);
    const queue: string[] = [node.id];

    while (queue.length > 0) {
      const current = queue.shift()!;
      const outs = outgoingEdges.get(current);
      if (!outs) continue;
      for (const edge of outs) {
        const targetNode = nodeById.get(edge.target);
        if (!targetNode || targetNode.kind !== 'fx') continue;

        let sounds = fxReachingSounds.get(targetNode.id);
        if (!sounds) {
          sounds = new Set<string>();
          fxReachingSounds.set(targetNode.id, sounds);
        }
        sounds.add(node.id);

        if (!visited.has(targetNode.id)) {
          visited.add(targetNode.id);
          queue.push(targetNode.id);
        }
      }
    }
  }

  const sharedFxIds = new Set<string>();
  for (const [fxId, sounds] of fxReachingSounds) {
    if (sounds.size >= 2) {
      sharedFxIds.add(fxId);
    }
  }

  // Solo detection for active audible roles / energy.
  const soundNodes = doc.nodes.filter((n): n is SoundNode => n.kind === 'sound');
  const anySolo = soundNodes.some((s) => s.solo);
  const isSoundAudible = (sound: SoundNode): boolean => !sound.muted && (!anySolo || sound.solo);

  // Collect all stage IDs (preserving stageOrder first, plus any extra stage nodes).
  const stageIds: string[] = [];
  const stageIdSet = new Set<string>();
  for (const stageId of doc.stageOrder) {
    const node = nodeById.get(stageId);
    if (node && node.kind === 'stage' && !stageIdSet.has(stageId)) {
      stageIds.push(stageId);
      stageIdSet.add(stageId);
    }
  }
  for (const node of doc.nodes) {
    if (node.kind === 'stage' && !stageIdSet.has(node.id)) {
      stageIds.push(node.id);
      stageIdSet.add(node.id);
    }
  }

  const pathsByStage: Record<string, ResolvedStagePath[]> = {};
  const standaloneFxByStage: Record<string, string[]> = {};
  const stageEnergy: Record<string, number> = {};
  const stageRoles: Record<string, ReadonlySet<MusicalRole | 'tension'>> = {};
  const activeNodesCache = new Map<string, ReadonlySet<string>>();
  const activeEdgesCache = new Map<string, ReadonlySet<string>>();

  for (const stageId of stageIds) {
    const rawPaths: { soundNodeId: string | null; fxChainIds: string[] }[] = [];
    const directSoundIds = new Set<string>();
    const standaloneSet = new Set<string>();
    const roles = new Set<MusicalRole | 'tension'>();

    // Upstream DFS from stageId with per-branch cycle guard.
    const visiting = new Set<string>([stageId]);

    const walkUpstream = (currentId: string, reversedFxChain: string[]): void => {
      const incs = incomingEdges.get(currentId);
      if (!incs || incs.length === 0) {
        // Root FX chain with 0 upstream Sound Nodes: check for standalone Filter Riser (noiseLift > 0).
        if (reversedFxChain.length > 0) {
          const forwardFxChain = [...reversedFxChain].reverse();
          let hasStandaloneRiser = false;
          for (const fxId of forwardFxChain) {
            const fxNode = nodeById.get(fxId);
            if (
              fxNode &&
              fxNode.kind === 'fx' &&
              fxNode.fxType === 'filterRiser' &&
              fxNode.params.noiseLift > 0 &&
              (fxReachingSounds.get(fxId)?.size ?? 0) === 0
            ) {
              hasStandaloneRiser = true;
              standaloneSet.add(fxId);
              if (!fxNode.bypassed) {
                roles.add('tension');
              }
            }
          }
          if (hasStandaloneRiser) {
            rawPaths.push({ soundNodeId: null, fxChainIds: forwardFxChain });
          }
        }
        return;
      }

      for (const edge of incs) {
        const srcId = edge.source;
        if (visiting.has(srcId)) continue;
        const srcNode = nodeById.get(srcId);
        if (!srcNode) continue;

        if (srcNode.kind === 'sound') {
          const forwardFxChain = [...reversedFxChain].reverse();
          if (forwardFxChain.length === 0) {
            directSoundIds.add(srcNode.id);
          }
          rawPaths.push({ soundNodeId: srcNode.id, fxChainIds: forwardFxChain });
          if (isSoundAudible(srcNode)) {
            roles.add(srcNode.role);
            if (srcNode.soundType === 'snare' && srcNode.params.autoBuildRoll === true) {
              roles.add('tension');
            }
            for (const fxId of forwardFxChain) {
              const fxNode = nodeById.get(fxId);
              if (
                fxNode &&
                fxNode.kind === 'fx' &&
                fxNode.fxType === 'filterRiser' &&
                !fxNode.bypassed
              ) {
                roles.add('tension');
                break;
              }
            }
          }
        } else if (srcNode.kind === 'fx') {
          visiting.add(srcId);
          reversedFxChain.push(srcId);
          walkUpstream(srcId, reversedFxChain);
          reversedFxChain.pop();
          visiting.delete(srcId);
        }
      }
    };

    walkUpstream(stageId, []);

    // Compute AUTO SEND flags per path for this stage.
    const resolvedPaths: ResolvedStagePath[] = rawPaths.map((p) => {
      const autoSendFxIds = new Set<string>();
      if (p.soundNodeId !== null && p.fxChainIds.length > 0 && directSoundIds.has(p.soundNodeId)) {
        for (const fxId of p.fxChainIds) {
          const fxNode = nodeById.get(fxId) as FxNode | undefined;
          if (fxNode && fxNode.kind === 'fx' && SEND_ELIGIBLE_FX_TYPES.has(fxNode.fxType)) {
            autoSendFxIds.add(fxId);
          }
        }
      }
      return {
        stageId,
        soundNodeId: p.soundNodeId,
        fxChainIds: p.fxChainIds,
        autoSendFxIds,
      };
    });

    pathsByStage[stageId] = resolvedPaths;
    standaloneFxByStage[stageId] = Array.from(standaloneSet);
    stageRoles[stageId] = roles;
    stageEnergy[stageId] = Math.min(5, roles.size);

    // Precompute active nodes & edges upstream of this stage (including muted/bypassed cables).
    const activeNodes = new Set<string>([stageId]);
    const bfsQueue: string[] = [stageId];
    while (bfsQueue.length > 0) {
      const curr = bfsQueue.shift()!;
      const incs = incomingEdges.get(curr);
      if (!incs) continue;
      for (const edge of incs) {
        const srcNode = nodeById.get(edge.source);
        if (!srcNode || (srcNode.kind !== 'sound' && srcNode.kind !== 'fx')) continue;
        if (!activeNodes.has(edge.source)) {
          activeNodes.add(edge.source);
          if (srcNode.kind === 'fx') {
            bfsQueue.push(edge.source);
          }
        }
      }
    }

    const activeEdges = new Set<string>();
    for (const edge of doc.edges) {
      if (activeNodes.has(edge.source) && activeNodes.has(edge.target)) {
        activeEdges.add(edge.id);
      }
    }

    activeNodesCache.set(stageId, activeNodes);
    activeEdgesCache.set(stageId, activeEdges);
  }

  return {
    pathsByStage,
    sharedFxIds,
    standaloneFxByStage,
    stageEnergy,
    stageRoles,
    activeNodeIdsForStage(stageId: string): ReadonlySet<string> {
      return activeNodesCache.get(stageId) ?? new Set<string>();
    },
    activeEdgeIdsForStage(stageId: string): ReadonlySet<string> {
      return activeEdgesCache.get(stageId) ?? new Set<string>();
    },
  };
}
