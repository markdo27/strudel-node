import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { NodeSize } from '../../src/components/graph/flow-graph';
import { useDeepPanelPush } from '../../src/components/graph/useDeepPanelPush';
import type { NodePosition, PatchDocument } from '../../src/model/schema';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';
import { usePatchStore } from '../../src/store/usePatchStore';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CARD_WIDTH = 290;
const CLOSED_HEIGHT = 140;
const OPEN_HEIGHT = 300;
const store = () => usePatchStore.getState();

/** What the canvas would measure: sound cards grow while their Deep panel is open. */
function measure(doc: PatchDocument): ReadonlyMap<string, NodeSize> {
  return new Map(
    doc.nodes.map((node) => [
      node.id,
      { width: CARD_WIDTH, height: node.kind === 'sound' && node.expanded ? OPEN_HEIGHT : CLOSED_HEIGHT },
    ]),
  );
}

function Harness({ measured }: { measured: ReadonlyMap<string, NodeSize> }) {
  useDeepPanelPush(
    usePatchStore((s) => s.doc),
    measured,
  );
  return null;
}

let root: Root | null = null;

/** Runs a store action, then re-renders with the sizes the canvas would measure afterwards. */
function step(action: () => void = () => {}): void {
  act(action);
  act(() => root?.render(createElement(Harness, { measured: measure(store().doc) })));
}

function y(id: string): number {
  return (store().doc.nodes.find((n) => n.id === id)?.position as NodePosition).y;
}

function withLayout(doc: PatchDocument, expanded: Record<string, boolean>, ys: Record<string, number>): PatchDocument {
  return {
    ...doc,
    nodes: doc.nodes.map((node) => {
      const nextY = ys[node.id] as number | undefined;
      const position = nextY === undefined ? node.position : { x: node.position.x, y: nextY };
      const open = expanded[node.id] as boolean | undefined;
      return node.kind === 'sound' && open !== undefined ? { ...node, position, expanded: open } : { ...node, position };
    }),
  };
}

const START = { kick: 80, hat: 240, acid: 400 };

describe('useDeepPanelPush', () => {
  beforeEach(() => {
    const doc = STARTER_RIGS.find((r) => r.id === 'berlin-warehouse')!.build();
    usePatchStore.setState({ doc, past: [], future: [], selectedNodeId: null, hoveredNodeId: null, toast: null });
    root = createRoot(document.createElement('div'));
    step();
  });

  afterEach(() => {
    act(() => root?.unmount());
    root = null;
  });

  it('starts from the starter layout', () => {
    expect([y('kick-main'), y('hat-main'), y('acid-main')]).toEqual([START.kick, START.hat, START.acid]);
  });

  it('pushes the hat below an open kick panel and brings it back when the panel closes', () => {
    step(() => store().toggleNodeExpanded('kick-main'));
    expect(y('hat-main')).toBe(START.kick + OPEN_HEIGHT);

    step(() => store().toggleNodeExpanded('kick-main'));
    expect([y('hat-main'), y('acid-main')]).toEqual([START.hat, START.acid]);
  });

  it('sends acid home when stacked kick and hat panels close kick first', () => {
    step(() => store().toggleNodeExpanded('kick-main'));
    step(() => store().toggleNodeExpanded('hat-main'));
    expect(y('acid-main')).toBeGreaterThan(START.kick + OPEN_HEIGHT + CLOSED_HEIGHT);

    step(() => store().toggleNodeExpanded('kick-main'));
    step(() => store().toggleNodeExpanded('hat-main'));
    expect([y('hat-main'), y('acid-main')]).toEqual([START.hat, START.acid]);
  });

  it('keeps push records across undo, which keeps the live layout', () => {
    step(() => store().toggleNodeExpanded('kick-main'));
    step(() => store().toggleNodeMute('acid-main'));
    step(() => store().undo());
    expect(y('hat-main')).toBe(START.kick + OPEN_HEIGHT);

    step(() => store().toggleNodeExpanded('kick-main'));
    expect(y('hat-main')).toBe(START.hat);
  });

  it('forgets old pushes when a document is loaded, so cards with the same ids stay put', () => {
    step(() => store().toggleNodeExpanded('kick-main'));
    const pushedHat = y('hat-main');
    // A saved set where the kick panel is closed and the hat sits exactly where it was pushed.
    const saved = withLayout(structuredClone(store().doc), { 'kick-main': false }, { 'hat-main': pushedHat });

    step(() => store().loadDocument(saved));
    expect(y('hat-main')).toBe(pushedHat);
  });

  it('pushes again after a load even when the open panel keeps the same height', () => {
    step(() => store().toggleNodeExpanded('kick-main'));
    // A saved set with the kick panel open and the hat still under it.
    const saved = withLayout(structuredClone(store().doc), { 'kick-main': true }, { 'hat-main': START.hat, 'acid-main': START.acid });

    step(() => store().loadDocument(saved));
    expect(y('hat-main')).toBe(START.kick + OPEN_HEIGHT);
  });
});
