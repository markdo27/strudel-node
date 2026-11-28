import { describe, expect, it } from 'vitest';
import { listTrackRows, preferredTapId } from '../../src/model/arrangement';
import { routeStagesThroughFx } from '../../src/model/fx-insert';
import type { PatchDocument, StudioEdge, StudioNode } from '../../src/model/schema';
import { keepStagesAfterRemoval, stagesReachedFrom } from '../../src/model/stage-reach';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';
import { usePatchStore } from '../../src/store/usePatchStore';

let edgeCounter = 1;
const makeEdgeId = (edges: readonly StudioEdge[]) => {
  let id = `r-edge-${edgeCounter++}`;
  while (edges.some((edge) => edge.id === id)) id = `r-edge-${edgeCounter++}`;
  return id;
};

/**
 * A small song built from rig cards: sounds A and B, FX F1 and F2, parts P1 and P2.
 * Wiring is given per test, so each case shows exactly the cables it is about.
 */
function song(wires: readonly [string, string][]): PatchDocument {
  const rig = STARTER_RIGS.find((r) => r.id === 'berlin-warehouse');
  if (!rig) throw new Error('missing rig');
  const base = rig.build();
  const pick = (kind: StudioNode['kind']) => {
    const node = base.nodes.find((n) => n.kind === kind);
    if (!node) throw new Error(`rig has no ${kind}`);
    return node;
  };
  const as = (node: StudioNode, id: string, label: string) => ({ ...node, id, label }) as StudioNode;
  const nodes: StudioNode[] = [
    as(pick('sound'), 'A', 'Sound A'),
    as(pick('sound'), 'B', 'Sound B'),
    as(pick('fx'), 'F1', 'Echo'),
    as(pick('fx'), 'F2', 'Drive'),
    as(pick('stage'), 'P1', 'INTRO'),
    as(pick('stage'), 'P2', 'DROP'),
    pick('master'),
  ];
  return {
    ...base,
    nodes,
    stageOrder: ['P1', 'P2'],
    transport: { ...base.transport, activeStageId: 'P1' },
    edges: wires.map(([source, target], index) => ({ id: `w${index}`, source, target })),
  };
}

const has = (doc: PatchDocument, source: string, target: string) =>
  doc.edges.some((edge) => edge.source === source && edge.target === target);

describe('stages a card plays in', () => {
  it('follows FX chains and stops at sounds', () => {
    const doc = song([['A', 'F1'], ['F1', 'F2'], ['F2', 'P2'], ['A', 'P1']]);
    expect([...stagesReachedFrom(doc, 'A')].sort()).toEqual(['P1', 'P2']);
    expect([...stagesReachedFrom(doc, 'F1')]).toEqual(['P2']);
    expect(stagesReachedFrom(doc, 'B').size).toBe(0);
  });
});

describe('removing on SOUND keeps the song', () => {
  it('unplugging sound -> FX puts the sound back in the parts the FX played', () => {
    const before = song([['A', 'F1'], ['F1', 'P1'], ['F1', 'P2']]);
    const after = { ...before, edges: before.edges.filter((e) => !(e.source === 'A' && e.target === 'F1')) };
    const kept = keepStagesAfterRemoval(before, after, makeEdgeId);
    expect(has(kept, 'A', 'P1') && has(kept, 'A', 'P2')).toBe(true);
  });

  it('deleting the last FX of a chain moves its parts to the FX before it, not the sound', () => {
    const before = song([['A', 'F1'], ['F1', 'F2'], ['F2', 'P2']]);
    const after = {
      ...before,
      nodes: before.nodes.filter((n) => n.id !== 'F2'),
      edges: before.edges.filter((e) => e.source !== 'F2' && e.target !== 'F2'),
    };
    const kept = keepStagesAfterRemoval(before, after, makeEdgeId);
    expect(has(kept, 'F1', 'P2')).toBe(true);
    expect(has(kept, 'A', 'P2')).toBe(false);
  });

  it('leaves the doc alone when the sound still reaches every part another way', () => {
    const before = song([['A', 'F1'], ['F1', 'P1'], ['A', 'P1']]);
    const after = { ...before, edges: before.edges.filter((e) => !(e.source === 'A' && e.target === 'F1')) };
    expect(keepStagesAfterRemoval(before, after, makeEdgeId)).toBe(after);
  });

  it('does not bring back a part that was removed', () => {
    const before = song([['A', 'F1'], ['F1', 'P2']]);
    const after = {
      ...before,
      nodes: before.nodes.filter((n) => n.id !== 'F1' && n.id !== 'P2'),
      edges: [],
      stageOrder: ['P1'],
    };
    expect(keepStagesAfterRemoval(before, after, makeEdgeId)).toBe(after);
  });
});

describe('store removals keep the song, one undo step each', () => {
  it('removeEdge between cards keeps the parts; a part cable is a real unplug', () => {
    usePatchStore.setState({ doc: song([['A', 'F1'], ['F1', 'P2'], ['B', 'P1']]), past: [], future: [] });
    usePatchStore.getState().removeEdge('w0');
    expect(has(usePatchStore.getState().doc, 'A', 'P2')).toBe(true);
    expect(usePatchStore.getState().past).toHaveLength(1);
    usePatchStore.getState().removeEdge('w2');
    expect(has(usePatchStore.getState().doc, 'B', 'P1')).toBe(false);
    usePatchStore.getState().undo();
    usePatchStore.getState().undo();
    expect(has(usePatchStore.getState().doc, 'A', 'F1')).toBe(true);
    expect(has(usePatchStore.getState().doc, 'A', 'P2')).toBe(false);
  });

  it('removeNode and removeNodes on an FX hand its parts back to the sound', () => {
    usePatchStore.setState({ doc: song([['A', 'F1'], ['F1', 'P1']]), past: [], future: [] });
    usePatchStore.getState().removeNode('F1');
    expect(has(usePatchStore.getState().doc, 'A', 'P1')).toBe(true);
    usePatchStore.setState({ doc: song([['B', 'F2'], ['F2', 'P2']]), past: [], future: [] });
    usePatchStore.getState().removeNodes(['F2']);
    expect(has(usePatchStore.getState().doc, 'B', 'P2')).toBe(true);
    expect(usePatchStore.getState().past).toHaveLength(1);
  });
});

describe('wiring into an FX that already plays through a later FX', () => {
  it('leaves the source in its parts when the FX chain already plays somewhere', () => {
    const doc = song([['F1', 'F2'], ['F2', 'P2'], ['A', 'P1'], ['A', 'F1']]);
    expect(routeStagesThroughFx(doc, 'A', 'F1', makeEdgeId)).toBe(doc);
  });
});

describe('shared FX and a plain cell click', () => {
  it('never starts a cell on an FX another sound also flows through', () => {
    const doc = song([['A', 'F1'], ['B', 'F1'], ['F1', 'P1'], ['F1', 'P2']]);
    const row = listTrackRows(doc).find((r) => r.id === 'A');
    if (!row) throw new Error('missing row A');
    expect(row.versions.find((v) => v.tapId === 'F1')?.shared).toBe(true);
    expect(preferredTapId(doc, row)).toBe('A');
  });
});
