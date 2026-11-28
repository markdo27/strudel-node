import { beforeEach, describe, expect, it } from 'vitest';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';
import { removeNodesFromDoc } from '../../src/store/bulk-remove';
import { dropFromSelection, keepExistingSelection, selectMany } from '../../src/store/selection';
import { usePatchStore } from '../../src/store/usePatchStore';

const rig = () => STARTER_RIGS[0].build();

describe('removeNodesFromDoc', () => {
  it('removes several cards and every cable touching them in one go', () => {
    const doc = rig();
    const sounds = doc.nodes.filter((n) => n.kind === 'sound').slice(0, 2).map((n) => n.id);
    const result = removeNodesFromDoc(doc, sounds);
    expect([...result.removedIds].sort()).toEqual([...sounds].sort());
    expect(result.doc.nodes.some((n) => sounds.includes(n.id))).toBe(false);
    expect(result.doc.edges.some((e) => sounds.includes(e.source) || sounds.includes(e.target))).toBe(false);
    expect(doc.nodes.some((n) => n.id === sounds[0])).toBe(true);
  });

  it('keeps the Master card and the first stage when everything is selected', () => {
    const doc = rig();
    const result = removeNodesFromDoc(doc, doc.nodes.map((n) => n.id));
    expect(result.keptMaster).toBe(true);
    expect(result.keptStageId).toBe(doc.stageOrder[0]);
    expect(result.doc.nodes.map((n) => n.kind).sort()).toEqual(['master', 'stage']);
    expect(result.doc.stageOrder).toEqual([doc.stageOrder[0]]);
    expect(result.doc.transport.activeStageId).toBe(doc.stageOrder[0]);
  });

  it('moves the active stage to the next one in song order when it is removed', () => {
    const doc = rig();
    const withBuildActive = { ...doc, transport: { ...doc.transport, activeStageId: 'build' } };
    const result = removeNodesFromDoc(withBuildActive, ['build', 'main']);
    expect(result.doc.transport.activeStageId).toBe('break');
  });

  it('returns the same document when only the Master card is selected', () => {
    const doc = rig();
    const result = removeNodesFromDoc(doc, ['master']);
    expect(result.doc).toBe(doc);
    expect(result.removedIds).toEqual([]);
  });
});

describe('selection helpers', () => {
  it('names a single card only when exactly one is picked', () => {
    expect(selectMany(['a']).selectedNodeId).toBe('a');
    expect(selectMany(['a', 'b', 'a'])).toEqual({ selectedNodeId: null, selectedNodeIds: ['a', 'b'] });
    expect(dropFromSelection(selectMany(['a', 'b']), ['b'])).toEqual({ selectedNodeId: 'a', selectedNodeIds: ['a'] });
  });

  it('drops cards that no longer exist after undo', () => {
    const doc = rig();
    const kept = keepExistingSelection(selectMany(['master', 'gone']), doc);
    expect(kept.selectedNodeIds).toEqual(['master']);
  });
});

describe('store bulk selection, delete and new canvas', () => {
  beforeEach(() => usePatchStore.getState().loadRig('berlin-warehouse'));

  it('removeNodes is a single undo step', () => {
    const before = usePatchStore.getState().doc;
    const ids = before.nodes.filter((n) => n.kind === 'sound' || n.kind === 'fx').map((n) => n.id);
    usePatchStore.getState().setSelectedNodes(ids);
    expect(usePatchStore.getState().selectedNodeIds).toEqual(ids);
    usePatchStore.getState().removeNodes(ids);
    const after = usePatchStore.getState();
    expect(after.doc.nodes.every((n) => n.kind === 'stage' || n.kind === 'master')).toBe(true);
    expect(after.selectedNodeIds).toEqual([]);
    after.undo();
    expect(usePatchStore.getState().doc.nodes).toHaveLength(before.nodes.length);
  });

  it('warns when the selection held cards that must stay', () => {
    const doc = usePatchStore.getState().doc;
    usePatchStore.getState().removeNodes(doc.nodes.map((n) => n.id));
    const state = usePatchStore.getState();
    expect(state.toast?.kind).toBe('warn');
    expect(state.doc.nodes.filter((n) => n.kind === 'stage')).toHaveLength(1);
  });

  it('newProject opens a blank five-stage canvas that undo can bring back from', () => {
    const before = usePatchStore.getState().doc;
    usePatchStore.getState().newProject();
    const fresh = usePatchStore.getState().doc;
    expect(fresh.nodes.filter((n) => n.kind === 'sound' || n.kind === 'fx')).toEqual([]);
    expect(fresh.stageOrder).toHaveLength(5);
    expect(fresh.edges).toEqual([]);
    expect(usePatchStore.getState().toast?.kind).toBe('info');
    usePatchStore.getState().undo();
    expect(usePatchStore.getState().doc.nodes).toHaveLength(before.nodes.length);
  });
});
