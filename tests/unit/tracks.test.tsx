import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** No real audio in unit tests; the part strip and stage headers only ask the engine to queue. */
const engine = vi.hoisted(() => ({
  isPlaying: vi.fn(() => false),
  queueStage: vi.fn(),
  subscribeVisualFrame: vi.fn(() => () => undefined),
  subscribeError: vi.fn(() => () => undefined),
  getMasterBus: vi.fn(() => null),
  getAudioContext: vi.fn(() => null),
  syncDocument: vi.fn(),
}));
vi.mock('../../src/audio/live-engine', () => ({ liveEngine: engine, preloadAudioModules: vi.fn() }));

import { partDisplayName } from '../../src/components/display-names';
import { PartStrip } from '../../src/components/graph/PartStrip';
import { SOUND_BAR_LABELS } from '../../src/components/sound-labels';
import { TrackCell } from '../../src/components/tracks/TrackCell';
import { reorderedStages } from '../../src/components/tracks/StageHeader';
import {
  cellTapIds,
  listTrackRows,
  preferredTapId,
  setCellTaps,
  songPosition01,
  stageSpans,
  type TrackRow,
} from '../../src/model/arrangement';
import { routeStagesThroughFx } from '../../src/model/fx-insert';
import type { PatchDocument, StudioEdge } from '../../src/model/schema';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';
import { usePatchStore } from '../../src/store/usePatchStore';
import { readSavedView, useViewStore, VIEW_KEY } from '../../src/store/view';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function rigDoc(id: string): PatchDocument {
  const rig = STARTER_RIGS.find((r) => r.id === id);
  if (!rig) throw new Error(`missing rig ${id}`);
  return rig.build();
}

let edgeCounter = 1;
const makeEdgeId = (edges: readonly StudioEdge[]) => {
  let id = `t-edge-${edgeCounter++}`;
  while (edges.some((edge) => edge.id === id)) id = `t-edge-${edgeCounter++}`;
  return id;
};

const isStage = (doc: PatchDocument, id: string) => doc.nodes.some((n) => n.id === id && n.kind === 'stage');
const stagesFedBy = (doc: PatchDocument, id: string) =>
  doc.edges.filter((e) => e.source === id && isStage(doc, e.target)).map((e) => e.target).sort();

/** A sound row wired straight into at least one stage, plus a stage it is not in yet. */
function rowWithFreeStage(doc: PatchDocument): { row: TrackRow; onStage: string; offStage: string } {
  for (const row of listTrackRows(doc)) {
    if (row.kind !== 'sound') continue;
    const spans = stageSpans(doc).spans;
    const on = spans.find((span) => cellTapIds(doc, row, span.id).length > 0);
    const off = spans.find((span) => cellTapIds(doc, row, span.id).length === 0);
    if (on && off) return { row, onStage: on.id, offStage: off.id };
  }
  throw new Error('rig has no sound that plays in some parts only');
}

describe('song grid model', () => {
  const doc = rigDoc('berlin-warehouse');

  it('lists every sound once, clean version first, FX versions after', () => {
    const rows = listTrackRows(doc);
    const soundIds = doc.nodes.filter((n) => n.kind === 'sound').map((n) => n.id);
    expect(rows.filter((r) => r.kind === 'sound').map((r) => r.id)).toEqual(soundIds);
    for (const row of rows.filter((r) => r.kind === 'sound')) {
      expect(row.versions[0]).toMatchObject({ tapId: row.id, clean: true, fxLabels: [] });
      for (const version of row.versions.slice(1)) {
        expect(version.clean).toBe(false);
        expect(version.fxLabels.length).toBeGreaterThan(0);
      }
    }
    const kick = rows.find((r) => r.id === 'kick-main');
    expect(kick?.versions.some((v) => v.tapId === 'fx-rumble')).toBe(true);
  });

  it('turns a cell on and off by adding and removing one edge into the stage', () => {
    const { row, offStage } = rowWithFreeStage(doc);
    const tap = preferredTapId(doc, row);
    const on = setCellTaps(doc, row.id, offStage, [tap], makeEdgeId);
    expect(on.edges).toHaveLength(doc.edges.length + 1);
    expect(cellTapIds(on, row, offStage)).toEqual([tap]);
    const off = setCellTaps(on, row.id, offStage, [], makeEdgeId);
    expect(cellTapIds(off, row, offStage)).toEqual([]);
    expect(off.edges.map((e) => e.id)).toEqual(doc.edges.map((e) => e.id));
  });

  it('returns the same document when nothing changes, and ignores taps of other rows', () => {
    const { row, onStage } = rowWithFreeStage(doc);
    expect(setCellTaps(doc, row.id, onStage, cellTapIds(doc, row, onStage), makeEdgeId)).toBe(doc);
    expect(setCellTaps(doc, row.id, 'no-such-stage', [row.id], makeEdgeId)).toBe(doc);
    const stranger = doc.nodes.find((n) => n.kind === 'sound' && n.id !== row.id);
    const next = setCellTaps(doc, row.id, onStage, [stranger?.id ?? 'x'], makeEdgeId);
    expect(next.edges.some((e) => e.source === stranger?.id && e.target === onStage && !doc.edges.includes(e))).toBe(false);
  });

  it('lays the stages out in song order with running start bars', () => {
    const { spans, totalBars } = stageSpans(doc);
    expect(spans.map((s) => s.id)).toEqual(doc.stageOrder);
    let start = 0;
    for (const span of spans) {
      expect(span.startBar).toBe(start);
      start += span.bars;
    }
    expect(totalBars).toBe(start);
    const last = spans[spans.length - 1];
    expect(songPosition01(spans, totalBars, last.id, 1)).toBe(1);
    expect(songPosition01(spans, totalBars, spans[0].id, 0)).toBe(0);
    expect(songPosition01(spans, totalBars, 'missing', 0.5)).toBeNull();
  });

  it('moves a dragged stage to where the target stage was', () => {
    expect(reorderedStages(['a', 'b', 'c', 'd'], 'a', 'c')).toEqual(['b', 'c', 'a', 'd']);
    expect(reorderedStages(['a', 'b', 'c', 'd'], 'd', 'b')).toEqual(['a', 'd', 'b', 'c']);
    expect(reorderedStages(['a', 'b'], 'a', 'zzz')).toEqual(['a', 'b']);
  });
});

describe('wiring into an FX keeps the music where it was', () => {
  it('a new FX takes over the stages its source fed directly', () => {
    const base = rigDoc('berlin-warehouse');
    const sound = base.nodes.find((n) => n.kind === 'sound' && stagesFedBy(base, n.id).length > 0);
    const template = base.nodes.find((n) => n.kind === 'fx');
    if (!sound || !template) throw new Error('rig is missing a sound or FX');
    const before = stagesFedBy(base, sound.id);
    const doc: PatchDocument = {
      ...base,
      nodes: [...base.nodes, { ...template, id: 'fx-new' }],
      edges: [...base.edges, { id: 'wire-new', source: sound.id, target: 'fx-new' }],
    };
    const routed = routeStagesThroughFx(doc, sound.id, 'fx-new', makeEdgeId);
    expect(stagesFedBy(routed, 'fx-new')).toEqual(before);
    expect(stagesFedBy(routed, sound.id)).toEqual([]);
    expect(routeStagesThroughFx(routed, sound.id, 'fx-new', makeEdgeId)).toBe(routed);
  });
});

describe('screen switch', () => {
  beforeEach(() => window.localStorage.removeItem(VIEW_KEY));

  it('opens on TRACKS unless SOUND was saved, and ignores junk', () => {
    expect(readSavedView()).toBe('tracks');
    window.localStorage.setItem(VIEW_KEY, 'sound');
    expect(readSavedView()).toBe('sound');
    window.localStorage.setItem(VIEW_KEY, 'stage-cards');
    expect(readSavedView()).toBe('tracks');
  });

  it('a row name opens SOUND on that card, then forgets it', () => {
    useViewStore.getState().setView('tracks');
    useViewStore.getState().showNode('kick-main');
    expect(useViewStore.getState()).toMatchObject({ view: 'sound', focusNodeId: 'kick-main' });
    expect(window.localStorage.getItem(VIEW_KEY)).toBe('sound');
    useViewStore.getState().clearFocusNode();
    expect(useViewStore.getState().focusNodeId).toBeNull();
  });
});

describe('store: song grid cells', () => {
  it('a cell change is one undo step', () => {
    const doc = rigDoc('berlin-warehouse');
    usePatchStore.setState({ doc, past: [], future: [] });
    const { row, offStage } = rowWithFreeStage(doc);
    usePatchStore.getState().setTrackCell(row.id, offStage, [row.id]);
    expect(cellTapIds(usePatchStore.getState().doc, row, offStage)).toEqual([row.id]);
    expect(usePatchStore.getState().past).toHaveLength(1);
    usePatchStore.getState().setTrackCell(row.id, offStage, [row.id]);
    expect(usePatchStore.getState().past).toHaveLength(1);
    usePatchStore.getState().undo();
    expect(cellTapIds(usePatchStore.getState().doc, row, offStage)).toEqual([]);
  });
});

let root: Root | null = null;
function mount(content: React.ReactNode): HTMLDivElement {
  const host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(content));
  return host;
}

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
  engine.queueStage.mockClear();
});

describe('TRACKS cell', () => {
  const doc = rigDoc('berlin-warehouse');
  const row = listTrackRows(doc).find((r) => r.versions.length > 1);
  if (!row) throw new Error('rig has no sound with an FX version');

  it('an empty cell turns on with the preferred version', () => {
    usePatchStore.setState({ doc, past: [], future: [] });
    const { row: free, offStage } = rowWithFreeStage(doc);
    const preferred = preferredTapId(doc, free);
    const host = mount(
      <TrackCell row={free} stageId={offStage} stageLabel="PART" tapIds={[]} preferredTapId={preferred} focused={false} />,
    );
    act(() => host.querySelector<HTMLButtonElement>('.track-cell-toggle')?.click());
    expect(cellTapIds(usePatchStore.getState().doc, free, offStage)).toEqual([preferred]);
  });

  it('▾ opens the version menu, Escape closes it and gives focus back', () => {
    const host = mount(
      <TrackCell row={row} stageId="main" stageLabel="MAIN" tapIds={[row.id]} preferredTapId={row.id} focused />,
    );
    const more = host.querySelector<HTMLButtonElement>('.track-cell-more');
    if (!more) throw new Error('no version button');
    act(() => more.click());
    const items = host.querySelectorAll('[role="menuitemcheckbox"]');
    expect(items).toHaveLength(row.versions.length);
    expect(items[0].getAttribute('aria-checked')).toBe('true');
    act(() => {
      items[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(host.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(more);
  });
});

describe('SOUND part strip', () => {
  it('shows every part and launches the one clicked', () => {
    const doc = rigDoc('berlin-warehouse');
    usePatchStore.setState({ doc, past: [], future: [] });
    engine.isPlaying.mockReturnValue(true);
    const host = mount(<PartStrip />);
    const chips = host.querySelectorAll<HTMLButtonElement>('.part-chip');
    expect(chips).toHaveLength(doc.stageOrder.length);
    const target = doc.stageOrder[doc.stageOrder.length - 1];
    act(() => chips[chips.length - 1].click());
    expect(usePatchStore.getState().doc.transport.activeStageId).toBe(target);
    expect(engine.queueStage).toHaveBeenCalledWith(target);
    engine.isPlaying.mockReturnValue(false);
  });

  it('keeps only the Part label and the part chips (the tabs go to TRACKS)', () => {
    const doc = rigDoc('berlin-warehouse');
    usePatchStore.setState({ doc });
    const host = mount(<PartStrip />);
    expect(host.querySelector('.part-strip-arrange')).toBeNull();
    expect(host.querySelector('.part-strip-label')?.textContent).toBe(SOUND_BAR_LABELS.part);
    const names = [...host.querySelectorAll('.part-chip')].map((chip) => chip.textContent);
    expect(names).toEqual(stageSpans(doc).spans.map((span) => partDisplayName(span.label)));
  });
});
