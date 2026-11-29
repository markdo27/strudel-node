import { describe, it, expect } from 'vitest';
import type { FxNode, PatchDocument, StudioNode } from '../../src/model/schema';
import { analyzeTopology } from '../../src/model/topology';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';
import { cableGeometries } from '../../src/components/graph/canvas-hooks';
import {
  buildFlowEdges,
  buildFlowNodes,
  nodeTone,
  reuseUnchanged,
  shallowEqualRecord,
  type FlowGraphInput,
} from '../../src/components/graph/flow-graph';
import {
  collectBranch,
  isLayoutOnlyChange,
  resolveFocusStageId,
} from '../../src/components/graph/highlight';
import {
  cablePointAt,
  distanceToCable,
  findNearestCable,
  isUnwiredFx,
  planExistingFxSplice,
} from '../../src/components/graph/splice';

function berlin(): PatchDocument {
  const rig = STARTER_RIGS.find((r) => r.id === 'berlin-warehouse');
  if (!rig) throw new Error('Berlin Warehouse rig missing');
  return rig.build();
}

/** Cable ids are positional, so tests look a cable up by its two ends. */
function edgeBetween(doc: PatchDocument, source: string, target: string): string {
  const edge = doc.edges.find((e) => e.source === source && e.target === target);
  if (!edge) throw new Error(`No cable ${source} -> ${target}`);
  return edge.id;
}

function withFreeFx(doc: PatchDocument, id = 'fx-free'): PatchDocument {
  const template = doc.nodes.find((n) => n.id === 'fx-delay') as FxNode;
  const free: FxNode = { ...template, id, position: { x: 300, y: 900 } };
  return { ...doc, nodes: [...doc.nodes, free] };
}

function moveNode(doc: PatchDocument, id: string, x: number, y: number): PatchDocument {
  return {
    ...doc,
    nodes: doc.nodes.map((n): StudioNode => (n.id === id ? { ...n, position: { x, y } } : n)),
  };
}

function flowInput(doc: PatchDocument, overrides: Partial<FlowGraphInput> = {}): FlowGraphInput {
  return {
    doc,
    topology: analyzeTopology(doc),
    focusStageId: 'main',
    hoveredNodeId: null,
    selectedNodeId: null,
    selectedEdgeId: null,
    spliceEdgeId: null,
    measured: new Map(),
    ...overrides,
  };
}

describe('focus stage', () => {
  it('follows the engine while playing and the picked stage otherwise', () => {
    expect(resolveFocusStageId(true, 'build', 'main')).toBe('build');
    expect(resolveFocusStageId(false, 'build', 'main')).toBe('main');
    expect(resolveFocusStageId(true, null, 'main')).toBe('main');
  });
});

describe('collectBranch', () => {
  const doc = berlin();
  const topology = analyzeTopology(doc);

  it('reveals everything feeding a hovered stage', () => {
    const branch = collectBranch(doc, topology, 'main');
    expect(branch.nodeIds).toEqual(topology.activeNodeIdsForStage('main'));
    expect(branch.edgeIds).toEqual(topology.activeEdgeIdsForStage('main'));
  });

  it('reveals the chain around a hovered FX card without crossing into sibling sounds', () => {
    const branch = collectBranch(doc, topology, 'fx-riser');
    expect([...branch.nodeIds].sort()).toEqual(['acid-main', 'build', 'build-2', 'fx-riser']);
    const expected = [
      edgeBetween(doc, 'acid-main', 'fx-riser'),
      edgeBetween(doc, 'fx-riser', 'build'),
      edgeBetween(doc, 'fx-riser', 'build-2'),
    ];
    expect([...branch.edgeIds].sort()).toEqual(expected.sort());
  });

  it('follows a sound through every FX it feeds down to the stages', () => {
    const branch = collectBranch(doc, topology, 'acid-main');
    const fxIds = ['fx-acid-muffle', 'fx-delay', 'fx-riser'];
    const stages = ['intro', 'build', 'main', 'break', 'build-2', 'main-2', 'outro'];
    expect([...branch.nodeIds].sort()).toEqual(['acid-main', ...fxIds, ...stages].sort());
    const expected = doc.edges
      .filter((e) => e.source === 'acid-main' || fxIds.includes(e.source))
      .map((e) => e.id);
    expect(expected).toHaveLength(10);
    expect([...branch.edgeIds].sort()).toEqual(expected.sort());
  });

  it('returns only itself for the master and nothing for an unknown id', () => {
    expect([...collectBranch(doc, topology, 'master').nodeIds]).toEqual(['master']);
    expect(collectBranch(doc, topology, 'nope').nodeIds.size).toBe(0);
  });
});

describe('isLayoutOnlyChange', () => {
  const doc = berlin();

  it('treats moving a card or opening its Deep panel as layout only', () => {
    expect(isLayoutOnlyChange(doc, moveNode(doc, 'kick-main', 10, 20))).toBe(true);
    const expanded: PatchDocument = {
      ...doc,
      nodes: doc.nodes.map((n): StudioNode => (n.id === 'kick-main' && n.kind === 'sound' ? { ...n, expanded: true } : n)),
    };
    expect(isLayoutOnlyChange(doc, expanded)).toBe(true);
  });

  it('flags anything the engine can hear', () => {
    expect(isLayoutOnlyChange(doc, doc)).toBe(false);
    const muted: PatchDocument = {
      ...doc,
      nodes: doc.nodes.map((n): StudioNode => (n.id === 'kick-main' && n.kind === 'sound' ? { ...n, muted: true } : n)),
    };
    expect(isLayoutOnlyChange(doc, muted)).toBe(false);
    expect(isLayoutOnlyChange(doc, { ...doc, meta: { ...doc.meta, bpm: 140 } })).toBe(false);
    expect(isLayoutOnlyChange(doc, { ...doc, edges: doc.edges.slice(1) })).toBe(false);
    expect(isLayoutOnlyChange(doc, withFreeFx(doc))).toBe(false);
  });
});

describe('cable hit testing', () => {
  const source = { x: 0, y: 0 };
  const target = { x: 400, y: 200 };

  it('runs from the source handle to the target handle', () => {
    expect(cablePointAt(source, target, 0)).toEqual(source);
    const end = cablePointAt(source, target, 1);
    expect(end.x).toBeCloseTo(400, 6);
    expect(end.y).toBeCloseTo(200, 6);
  });

  it('measures distance to the drawn curve', () => {
    const mid = cablePointAt(source, target, 0.5);
    expect(distanceToCable(mid, source, target)).toBeLessThan(1);
    expect(distanceToCable({ x: 200, y: 600 }, source, target)).toBeGreaterThan(300);
  });

  it('picks the closest cable inside the splice distance', () => {
    const cables = [
      { id: 'far', source: { x: 0, y: 500 }, target: { x: 400, y: 500 } },
      { id: 'near', source: { x: 0, y: 100 }, target: { x: 400, y: 100 } },
      { id: 'nearer', source: { x: 0, y: 110 }, target: { x: 400, y: 110 } },
    ];
    expect(findNearestCable({ x: 200, y: 112 }, cables)).toBe('nearer');
    expect(findNearestCable({ x: 200, y: 300 }, cables)).toBeNull();
  });
});

describe('drag-to-splice an FX card already on the canvas', () => {
  it('only accepts FX cards that have no cables yet', () => {
    const doc = withFreeFx(berlin());
    expect(isUnwiredFx(doc, 'fx-free')).toBe(true);
    expect(isUnwiredFx(doc, 'fx-hall')).toBe(false);
    expect(isUnwiredFx(doc, 'kick-main')).toBe(false);
    expect(isUnwiredFx(doc, 'missing')).toBe(false);
  });

  it('rewires source -> target into source -> fx -> target without touching the input', () => {
    const doc = withFreeFx(berlin());
    const before = structuredClone(doc);
    const hatToMain = edgeBetween(doc, 'hat-main', 'main');
    const plan = planExistingFxSplice(doc, hatToMain, 'fx-free');
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const pairs = plan.doc.edges.map((e) => `${e.source}>${e.target}`);
    expect(plan.doc.edges.some((e) => e.id === hatToMain)).toBe(false);
    expect(pairs).toContain('hat-main>fx-free');
    expect(pairs).toContain('fx-free>main');
    expect(new Set(plan.doc.edges.map((e) => e.id)).size).toBe(plan.doc.edges.length);
    expect(doc).toEqual(before);
  });

  it('explains why a splice is refused', () => {
    const doc = withFreeFx(berlin());
    const missing = planExistingFxSplice(doc, 'edge-404', 'fx-free');
    expect(missing).toEqual({ ok: false, reason: 'That cable is no longer there.' });
    const wired = planExistingFxSplice(doc, edgeBetween(doc, 'hat-main', 'main'), 'fx-hall');
    expect(wired.ok).toBe(false);
  });
});

describe('cableGeometries', () => {
  it('runs from the right edge of the source to the left edge of the target', () => {
    const doc = berlin();
    const kick = doc.nodes.find((n) => n.id === 'kick-main') as StudioNode;
    const rumble = doc.nodes.find((n) => n.id === 'fx-rumble') as StudioNode;
    const [first] = cableGeometries(doc, new Map());
    expect(first.id).toBe('edge-1');
    expect(first.source).toEqual({ x: kick.position.x + 290, y: kick.position.y + 75 });
    expect(first.target).toEqual({ x: rumble.position.x, y: rumble.position.y + 55 });

    const measured = new Map([['kick-main', { width: 300, height: 200 }]]);
    const [sized] = cableGeometries(doc, measured);
    expect(sized.source).toEqual({ x: kick.position.x + 300, y: kick.position.y + 100 });
  });
});

describe('flow graph', () => {
  it('lights cards feeding the focused stage, dims the rest, keeps unwired cards neutral', () => {
    const focus = new Set(['a']);
    const wired = new Set(['a', 'b', 'c']);
    expect(nodeTone('a', focus, new Set(), wired)).toBe('live');
    expect(nodeTone('b', focus, new Set(['b']), wired)).toBe('neutral');
    expect(nodeTone('c', focus, new Set(), wired)).toBe('dim');
    expect(nodeTone('d', focus, new Set(), wired)).toBe('neutral');
  });

  it('describes every card with the right tone and leaves the stages to TRACKS', () => {
    const doc = berlin();
    const nodes = buildFlowNodes(flowInput(doc));
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const kick = byId.get('kick-main');
    const pad = byId.get('pad-main');
    const roll = byId.get('roll-main');
    const master = byId.get('master');
    expect(kick?.type === 'sound' && kick.data.tone).toBe('live');
    // The drone pad plays through the hall into MAIN; the snare roll only feeds BUILD.
    expect(pad?.type === 'sound' && pad.data.tone).toBe('live');
    expect(roll?.type === 'sound' && roll.data.tone).toBe('dim');
    expect(master?.type === 'master' && master.data.autoSidechain).toBe(true);
    expect(byId.has('main')).toBe(false);
    expect(nodes).toHaveLength(doc.nodes.filter((n) => n.kind !== 'stage').length);
  });

  it('hovering a card reveals its branch', () => {
    const idle = buildFlowNodes(flowInput(berlin())).find((n) => n.id === 'fx-riser');
    expect(idle?.type === 'fx' && idle.data.tone).toBe('dim');
    const nodes = buildFlowNodes(flowInput(berlin(), { hoveredNodeId: 'fx-riser' }));
    const riser = nodes.find((n) => n.id === 'fx-riser');
    const acid = nodes.find((n) => n.id === 'acid-main');
    expect(riser?.type === 'fx' && riser.data.tone).toBe('neutral');
    expect(acid?.type === 'sound' && acid.data.tone).toBe('live');
  });

  it('draws only cables, none into a stage, plus display cables into master, flagged active, hovered, selected and splice target', () => {
    const doc = berlin();
    const stageIds = new Set(doc.nodes.filter((n) => n.kind === 'stage').map((n) => n.id));
    const kickRumble = edgeBetween(doc, 'kick-main', 'fx-rumble');
    const acidRiser = edgeBetween(doc, 'acid-main', 'fx-riser');
    const acidDelay = edgeBetween(doc, 'acid-main', 'fx-delay');
    const padHall = edgeBetween(doc, 'pad-main', 'fx-hall');
    const edges = buildFlowEdges(
      flowInput(doc, { hoveredNodeId: 'pad-main', selectedEdgeId: acidDelay, spliceEdgeId: acidRiser }),
    );
    expect(edges.every((e) => e.type === 'cable' && !stageIds.has(e.target))).toBe(true);
    const display = edges.filter((e) => e.data?.virtual);
    expect(display.length).toBeGreaterThan(0);
    expect(display.every((e) => e.target === 'master' && e.selectable === false && e.deletable === false)).toBe(true);
    const real = edges.filter((e) => !e.data?.virtual);
    const cable = (id: string) => {
      const edge = edges.find((e) => e.id === id);
      if (!edge || edge.type !== 'cable' || !edge.data) throw new Error(`cable ${id} missing`);
      return edge;
    };
    const soundToFx = doc.edges
      .filter((e) => !stageIds.has(e.target) && e.target !== 'master')
      .map((e) => e.id);
    expect(real.map((e) => e.id).sort()).toEqual(soundToFx.sort());
    expect(cable(kickRumble).data?.active).toBe(true);
    expect(cable(padHall).data?.active).toBe(true);
    expect(cable(acidRiser).data?.active).toBe(false);
    expect(cable(padHall).data?.hovered).toBe(true);
    expect(cable(acidDelay).selected).toBe(true);
    expect(cable(acidRiser).data?.spliceTarget).toBe(true);
  });

  it('hands back the same objects when nothing changed, and new ones only for what moved', () => {
    const doc = berlin();
    const input = flowInput(doc);
    const first = buildFlowNodes(input);
    const previous = new Map(first.map((n) => [n.id, n]));
    const again = reuseUnchanged(previous, buildFlowNodes(input));
    again.forEach((node, i) => expect(node).toBe(first[i]));

    const moved = moveNode(doc, 'kick-main', 5, 5);
    const next = reuseUnchanged(previous, buildFlowNodes({ ...input, doc: moved }));
    const changed = next.filter((node, i) => node !== first[i]).map((n) => n.id);
    expect(changed).toEqual(['kick-main']);
  });

  it('compares records by field identity with arrays element by element', () => {
    expect(shallowEqualRecord({ a: 1, list: ['x', 'y'] }, { a: 1, list: ['x', 'y'] })).toBe(true);
    expect(shallowEqualRecord({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(shallowEqualRecord({ o: {} }, { o: {} })).toBe(false);
    expect(shallowEqualRecord(undefined, {})).toBe(false);
  });
});
