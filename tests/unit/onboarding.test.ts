import { beforeEach, describe, expect, it } from 'vitest';
import type { ConnectionState } from '@xyflow/react';
import type { FxNode, PatchDocument, SoundNode } from '../../src/model/schema';
import { analyzeTopology } from '../../src/model/topology';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';
import { buildFlowNodes, routedNodeIds, type FlowGraphInput } from '../../src/components/graph/flow-graph';
import { wiringFromConnection } from '../../src/components/graph/CanvasOverlays';
import { hasOtherOpenModal } from '../../src/components/keyboard';
import {
  isTourDone,
  placeTourCard,
  TOUR_DONE_KEY,
  TOUR_STEPS,
  useTourStore,
} from '../../src/components/tour/tour-model';
import { useViewStore } from '../../src/store/view';

function berlin(): PatchDocument {
  const rig = STARTER_RIGS.find((r) => r.id === 'berlin-warehouse');
  if (!rig) throw new Error('Berlin Warehouse rig missing');
  return rig.build();
}

/** Adds a sound and an FX card with no cables at all. */
function withLooseCards(doc: PatchDocument): PatchDocument {
  const sound = doc.nodes.find((n) => n.kind === 'sound') as SoundNode;
  const fx = doc.nodes.find((n) => n.kind === 'fx') as FxNode;
  return {
    ...doc,
    nodes: [
      ...doc.nodes,
      { ...sound, id: 'loose-sound', position: { x: 0, y: 1200 } },
      { ...fx, id: 'loose-fx', position: { x: 300, y: 1200 } },
    ],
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

describe('not playing badge', () => {
  it('marks only the cards that reach no stage', () => {
    const doc = withLooseCards(berlin());
    const routed = routedNodeIds(analyzeTopology(doc));
    expect(routed.has('loose-sound')).toBe(false);
    expect(routed.has('loose-fx')).toBe(false);
    const wiredSound = berlin().edges.find((e) => e.source.length > 0)?.source;
    expect(wiredSound && routed.has(wiredSound)).toBe(true);

    const nodes = buildFlowNodes(flowInput(doc));
    const unrouted = nodes
      .filter((n) => n.type === 'sound' || n.type === 'fx')
      .filter((n) => (n.data as { unrouted: boolean }).unrouted)
      .map((n) => n.id);
    expect(unrouted.sort()).toEqual(['loose-fx', 'loose-sound']);
  });
});

describe('multi-select in the graph', () => {
  it('marks every selected card, and still honours a single selected card', () => {
    const doc = berlin();
    const ids = doc.nodes.filter((n) => n.kind === 'sound').slice(0, 3).map((n) => n.id);
    const many = buildFlowNodes(flowInput(doc, { selectedNodeIds: ids }));
    expect(many.filter((n) => n.selected).map((n) => n.id).sort()).toEqual([...ids].sort());
    const one = buildFlowNodes(flowInput(doc, { selectedNodeId: ids[0] }));
    expect(one.filter((n) => n.selected).map((n) => n.id)).toEqual([ids[0]]);
  });
});

describe('wiring hint', () => {
  const dragging = (nodeType: string, handleType: 'source' | 'target') =>
    ({ inProgress: true, fromNode: { type: nodeType }, fromHandle: { type: handleType } }) as unknown as ConnectionState;

  it('names what the dragged cable came from', () => {
    expect(wiringFromConnection({ inProgress: false } as ConnectionState)).toBeNull();
    expect(wiringFromConnection(dragging('sound', 'source'))).toBe('sound');
    expect(wiringFromConnection(dragging('fx', 'source'))).toBe('fx');
    expect(wiringFromConnection(dragging('stage', 'target'))).toBe('target');
  });
});

describe('other open dialogs', () => {
  it('ignores the tour itself but sees any other modal', () => {
    const root = document.createElement('div');
    root.innerHTML =
      '<div id="tour" role="dialog" aria-modal="true"></div><div id="notice" role="dialog" aria-modal="false"></div>';
    const tour = root.querySelector('#tour');
    expect(hasOtherOpenModal(tour, root)).toBe(false);
    expect(hasOtherOpenModal(null, root)).toBe(true);
    root.querySelector('#notice')?.setAttribute('aria-modal', 'true');
    expect(hasOtherOpenModal(tour, root)).toBe(true);
  });
});

describe('tour', () => {
  beforeEach(() => {
    window.localStorage.removeItem(TOUR_DONE_KEY);
    useTourStore.setState({ open: false, index: 0 });
  });

  it('walks every step and remembers it was finished', () => {
    const tour = useTourStore.getState();
    tour.start();
    for (let i = 0; i < TOUR_STEPS.length - 1; i += 1) useTourStore.getState().next();
    expect(useTourStore.getState().index).toBe(TOUR_STEPS.length - 1);
    expect(isTourDone()).toBe(false);
    useTourStore.getState().next();
    expect(useTourStore.getState().open).toBe(false);
    expect(isTourDone()).toBe(true);
  });

  it('has four steps: the two screens, a cell, the presets, PLAY', () => {
    expect(TOUR_STEPS.map((step) => step.id)).toEqual(['tabs', 'tracks', 'presets', 'play']);
  });

  it('opens the screen each step points into', () => {
    useViewStore.getState().setView('sound');
    useTourStore.getState().start();
    expect(useViewStore.getState().view).toBe('tracks');
    useViewStore.getState().setView('sound');
    useTourStore.getState().next();
    expect(useViewStore.getState().view).toBe('tracks');
    useViewStore.getState().setView('sound');
    useTourStore.getState().next();
    // The drawer and PLAY are on every screen, so those steps keep the one you are on.
    expect(useViewStore.getState().view).toBe('sound');
    useTourStore.getState().next();
    expect(useViewStore.getState().view).toBe('sound');
    useTourStore.getState().finish();
  });

  it('back never goes before the first step', () => {
    useTourStore.getState().start();
    useTourStore.getState().back();
    expect(useTourStore.getState().index).toBe(0);
  });

  it('places the card below, above, or centred, always inside the window', () => {
    const viewport = { width: 1200, height: 800 };
    const card = { width: 320, height: 180 };
    expect(placeTourCard(null, card, viewport)).toEqual({ left: 440, top: 310 });
    const below = placeTourCard({ left: 100, top: 50, width: 40, height: 30 }, card, viewport);
    expect(below.top).toBe(94);
    expect(below.left).toBeGreaterThanOrEqual(12);
    const above = placeTourCard({ left: 600, top: 700, width: 40, height: 40 }, card, viewport);
    expect(above.top).toBe(700 - 14 - 180);
    const tall = placeTourCard({ left: 0, top: 0, width: 240, height: 800 }, card, viewport);
    expect(tall.left).toBe(254);
  });
});
