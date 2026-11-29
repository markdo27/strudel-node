import { beforeEach, describe, expect, it } from 'vitest';
import type { FxNode, PatchDocument, SoundNode, StudioNode } from '../../src/model/schema';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';
import { usePatchStore } from '../../src/store/usePatchStore';

function rigDoc(rigId: string): PatchDocument {
  return STARTER_RIGS.find((r) => r.id === rigId)!.build();
}

function withFreeFx(doc: PatchDocument, id = 'fx-free'): PatchDocument {
  const template = doc.nodes.find((n) => n.id === 'fx-delay') as FxNode;
  const free: FxNode = { ...template, id, position: { x: 300, y: 900 } };
  return { ...doc, nodes: [...doc.nodes, free] };
}

function resetStore(doc: PatchDocument = rigDoc('berlin-warehouse')): void {
  usePatchStore.setState({
    doc,
    past: [],
    future: [],
    selectedNodeId: null,
    hoveredNodeId: null,
    toast: null,
  });
}

function nodeById(id: string): StudioNode | undefined {
  return usePatchStore.getState().doc.nodes.find((n) => n.id === id);
}

function kickPunch(): number {
  return (nodeById('kick-main') as SoundNode & { params: { punch: number } }).params.punch;
}

describe('undo and redo keep live state', () => {
  beforeEach(() => resetStore());

  it('reverts the knob but keeps FLOW mode when undoing a knob tweak', () => {
    const before = kickPunch();
    usePatchStore.getState().updateNodeParams('kick-main', { punch: 0.11 });
    usePatchStore.getState().setPlayMode('flow');

    usePatchStore.getState().undo();
    expect(kickPunch()).toBe(before);
    expect(usePatchStore.getState().doc.transport.playMode).toBe('flow');

    usePatchStore.getState().redo();
    expect(kickPunch()).toBe(0.11);
    expect(usePatchStore.getState().doc.transport.playMode).toBe('flow');
  });

  it('leaves a card where the user moved it when an earlier edit is undone', () => {
    usePatchStore.getState().updateNodeParams('kick-main', { punch: 0.11 });
    usePatchStore.getState().moveNode('hat-main', { x: 999, y: 777 });

    usePatchStore.getState().undo();
    expect(nodeById('hat-main')?.position).toEqual({ x: 999, y: 777 });

    usePatchStore.getState().moveNode('hat-main', { x: 12, y: 34 });
    usePatchStore.getState().redo();
    expect(kickPunch()).toBe(0.11);
    expect(nodeById('hat-main')?.position).toEqual({ x: 12, y: 34 });
  });

  it('keeps an open Deep panel open across undo', () => {
    usePatchStore.getState().updateNodeParams('kick-main', { punch: 0.11 });
    usePatchStore.getState().toggleNodeExpanded('kick-main');

    usePatchStore.getState().undo();
    expect((nodeById('kick-main') as SoundNode).expanded).toBe(true);
  });

  it('keeps the playing stage only when that stage exists after undo', () => {
    usePatchStore.getState().updateNodeParams('kick-main', { punch: 0.11 });
    usePatchStore.getState().setActiveStage('build');
    usePatchStore.getState().undo();
    expect(usePatchStore.getState().doc.transport.activeStageId).toBe('build');

    resetStore();
    const added = usePatchStore.getState().addStage('PEAK 2', 'custom', 32);
    usePatchStore.getState().setActiveStage(added);
    usePatchStore.getState().undo();
    expect(nodeById(added)).toBeUndefined();
    expect(usePatchStore.getState().doc.transport.activeStageId).toBe('main');
  });

  it('brings back a removed card at its old place and drops an added card on undo', () => {
    const hatBefore = nodeById('hat-main')!.position;
    usePatchStore.getState().removeNode('hat-main');
    usePatchStore.getState().undo();
    expect(nodeById('hat-main')?.position).toEqual(hatBefore);

    const fxId = usePatchStore.getState().addFxFromPreset('fx-filter');
    expect(fxId).not.toBeNull();
    usePatchStore.getState().moveNode(fxId!, { x: 50, y: 60 });
    usePatchStore.getState().undo();
    expect(nodeById(fxId!)).toBeUndefined();
  });

  it('restores the earlier rig exactly when undoing a rig load', () => {
    const berlinRiser = nodeById('fx-riser')!.position;
    usePatchStore.getState().loadRig('acid-peak');
    usePatchStore.getState().setPlayMode('flow');
    usePatchStore.getState().moveNode('fx-riser', { x: 5, y: 5 });

    usePatchStore.getState().undo();
    expect(usePatchStore.getState().doc.meta.name).toBe('Berlin Warehouse');
    expect(nodeById('fx-riser')?.position).toEqual(berlinRiser);
    expect(usePatchStore.getState().doc.transport.playMode).toBe('loop');

    usePatchStore.getState().moveNode('fx-riser', { x: 7, y: 7 });
    usePatchStore.getState().redo();
    expect(usePatchStore.getState().doc.meta.name).toBe('Acid Peak Hour');
    expect(nodeById('fx-riser')?.position).toEqual({ x: 5, y: 5 });
  });
});

describe('spliceExistingFx', () => {
  beforeEach(() => resetStore(withFreeFx(rigDoc('berlin-warehouse'))));

  it('rewires only the cables, records one undo step and keeps selection and cards', () => {
    usePatchStore.setState({ selectedNodeId: 'kick-main' });
    const before = usePatchStore.getState().doc;
    const edgesBefore = before.edges;
    const edgesSnapshot = structuredClone(edgesBefore);

    const hatToMain = before.edges.find((e) => e.source === 'hat-main' && e.target === 'main')!.id;
    expect(usePatchStore.getState().spliceExistingFx(hatToMain, 'fx-free')).toBe(true);

    const state = usePatchStore.getState();
    const pairs = state.doc.edges.map((e) => `${e.source}>${e.target}`);
    expect(pairs).toContain('hat-main>fx-free');
    expect(pairs).toContain('fx-free>main');
    expect(state.doc.edges.some((e) => e.id === hatToMain)).toBe(false);
    expect(state.doc.nodes).toBe(before.nodes);
    expect(state.doc.meta).toBe(before.meta);
    expect(state.doc.transport).toBe(before.transport);
    expect(state.doc.stageOrder).toBe(before.stageOrder);
    expect(edgesBefore).toEqual(edgesSnapshot);
    expect(state.past).toHaveLength(1);
    expect(state.past[0]).toBe(before);
    expect(state.future).toHaveLength(0);
    expect(state.selectedNodeId).toBe('kick-main');
    expect(state.toast).toBeNull();

    usePatchStore.getState().undo();
    expect(usePatchStore.getState().doc.edges).toEqual(edgesSnapshot);
  });

  it('shows a readable warning and changes nothing when the splice is refused', () => {
    usePatchStore.setState({ selectedNodeId: 'fx-free' });
    const before = usePatchStore.getState().doc;

    expect(usePatchStore.getState().spliceExistingFx('edge-404', 'fx-free')).toBe(false);
    let state = usePatchStore.getState();
    expect(state.doc).toBe(before);
    expect(state.past).toHaveLength(0);
    expect(state.selectedNodeId).toBe('fx-free');
    expect(state.toast).toMatchObject({ kind: 'warn', text: 'That cable is no longer there.' });

    expect(usePatchStore.getState().spliceExistingFx('edge-7', 'fx-hall')).toBe(false);
    state = usePatchStore.getState();
    expect(state.doc).toBe(before);
    expect(state.past).toHaveLength(0);
    expect(state.toast?.kind).toBe('warn');
    expect(state.toast?.text).toMatch(/free FX card/);
  });
});

describe('whole-document loads are counted so layout helpers can start fresh', () => {
  beforeEach(() => resetStore());
  const loads = () => usePatchStore.getState().documentLoads;

  it('counts starter set and file loads, with or without history', () => {
    const start = loads();
    usePatchStore.getState().loadRig('berlin-warehouse');
    expect(loads()).toBe(start + 1);
    usePatchStore.getState().loadDocument(rigDoc('berlin-warehouse'));
    expect(loads()).toBe(start + 2);
    usePatchStore.getState().loadDocument(rigDoc('berlin-warehouse'), false);
    expect(loads()).toBe(start + 3);
  });

  it('does not count a failed load, an edit, or an undo and redo of an edit', () => {
    const start = loads();
    usePatchStore.getState().loadRig('no-such-set');
    usePatchStore.getState().toggleNodeMute('kick-main');
    usePatchStore.getState().undo();
    usePatchStore.getState().redo();
    expect(loads()).toBe(start);
  });

  it('counts an undo or redo that steps across a load, since that swaps the whole set back', () => {
    usePatchStore.getState().toggleNodeMute('kick-main');
    usePatchStore.getState().loadRig('berlin-warehouse');
    const afterLoad = loads();
    usePatchStore.getState().undo();
    expect(loads()).toBe(afterLoad + 1);
    usePatchStore.getState().undo();
    expect(loads()).toBe(afterLoad + 1);
    usePatchStore.getState().redo();
    expect(loads()).toBe(afterLoad + 1);
    usePatchStore.getState().redo();
    expect(loads()).toBe(afterLoad + 2);
  });
});
