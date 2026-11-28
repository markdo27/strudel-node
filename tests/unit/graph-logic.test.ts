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
  buildSpineLinks,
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
    queuedStageId: null,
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
    expect([...branch.nodeIds].sort()).toEqual(['acid-main', 'build', 'fx-riser']);
    expect([...branch.edgeIds].sort()).toEqual(['edge-10', 'edge-9']);
  });

  it('follows a sound through every FX it feeds down to the stages', () => {
    const branch = collectBranch(doc, topology, 'acid-main');
    expect([...branch.nodeIds].sort()).toEqual(['acid-main', 'build', 'fx-delay', 'fx-riser', 'main']);
    expect([...branch.edgeIds].sort()).toEqual(['edge-10', 'edge-11', 'edge-12', 'edge-9']);
  });

  it('returns only itself for the master and nothing for an unknown id', () => {
    expect([...collectBranch(doc, topology, 'master').nodeIds]).toEqual(['master']);
    expect(collectBranch(doc, topology, 'nope').nodeIds.size).toBe(0);
  });
});

describe('buildSpineLinks', () => {
  it('links stages in song order and ends at the master', () => {
    const links = buildSpineLinks(berlin());
    expect(links.map((l) => `${l.source}>${l.target}`)).toEqual([
      'intro>build',
      'build>main',
      'main>break',
      'break>outro',
      'outro>master',
    ]);
    expect(links[0].id).toBe('spine:intro->build');
  });

  it('skips stage ids that no longer exist', () => {
    const doc = berlin();
    const links = buildSpineLinks({ ...doc, stageOrder: ['intro', 'ghost', 'main'] });
    expect(links.map((l) => `${l.source}>${l.target}`)).toEqual(['intro>main', 'main>master']);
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
    const plan = planExistingFxSplice(doc, 'edge-7', 'fx-free');
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const pairs = plan.doc.edges.map((e) => `${e.source}>${e.target}`);
    expect(plan.doc.edges.some((e) => e.id === 'edge-7')).toBe(false);
    expect(pairs).toContain('hat-main>fx-free');
    expect(pairs).toContain('fx-free>main');
    expect(new Set(plan.doc.edges.map((e) => e.id)).size).toBe(plan.doc.edges.length);
    expect(doc).toEqual(before);
  });

  it('explains why a splice is refused', () => {
    const doc = withFreeFx(berlin());
    const missing = planExistingFxSplice(doc, 'edge-404', 'fx-free');
    expect(missing).toEqual({ ok: false, reason: 'That cable is no longer there.' });
    const wired = planExistingFxSplice(doc, 'edge-7', 'fx-hall');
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

  it('describes every card with the right tone and stage data', () => {
    const nodes = buildFlowNodes(flowInput(berlin()));
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const kick = byId.get('kick-main');
    const pad = byId.get('pad-main');
    const main = byId.get('main');
    const master = byId.get('master');
    expect(kick?.type === 'sound' && kick.data.tone).toBe('live');
    expect(pad?.type === 'sound' && pad.data.tone).toBe('dim');
    expect(main?.type === 'stage' && main.data.focused).toBe(true);
    expect(main?.type === 'stage' && main.data.order).toBe(3);
    expect(master?.type === 'master' && master.data.autoSidechain).toBe(true);
  });

  it('hovering a card reveals its branch', () => {
    const nodes = buildFlowNodes(flowInput(berlin(), { hoveredNodeId: 'pad-main' }));
    const pad = nodes.find((n) => n.id === 'pad-main');
    const hall = nodes.find((n) => n.id === 'fx-hall');
    const intro = nodes.find((n) => n.id === 'intro');
    expect(pad?.type === 'sound' && pad.data.tone).toBe('neutral');
    expect(hall?.type === 'fx' && hall.data.tone).toBe('neutral');
    expect(intro?.type === 'stage' && intro.data.hovered).toBe(true);
  });

  it('builds the spine first, then cables flagged active, hovered, selected and splice target', () => {
    const edges = buildFlowEdges(
      flowInput(berlin(), { hoveredNodeId: 'pad-main', selectedEdgeId: 'edge-3', spliceEdgeId: 'edge-6' }),
    );
    expect(edges.slice(0, 5).every((e) => e.type === 'spine')).toBe(true);
    const cable = (id: string) => {
      const edge = edges.find((e) => e.id === id);
      if (!edge || edge.type !== 'cable' || !edge.data) throw new Error(`cable ${id} missing`);
      return edge;
    };
    expect(cable('edge-2').data?.active).toBe(true);
    expect(cable('edge-15').data?.active).toBe(false);
    expect(cable('edge-15').data?.hovered).toBe(true);
    expect(cable('edge-3').selected).toBe(true);
    expect(cable('edge-6').data?.spliceTarget).toBe(true);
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
