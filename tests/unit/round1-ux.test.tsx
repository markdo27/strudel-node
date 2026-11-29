import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** The drawer previews through the live engine; no real audio in unit tests. */
const engine = vi.hoisted(() => ({
  previewPreset: vi.fn(() => Promise.resolve()),
  stopPreview: vi.fn(),
  isPlaying: vi.fn(() => false),
  getMasterBus: vi.fn(() => null),
  getAudioContext: vi.fn(() => null),
  syncDocument: vi.fn(),
  queueStage: vi.fn(),
  start: vi.fn(() => Promise.resolve()),
  stop: vi.fn(),
  setPlayMode: vi.fn(),
  subscribeVisualFrame: vi.fn(() => () => undefined),
  subscribeError: vi.fn(() => () => undefined),
}));
vi.mock('../../src/audio/live-engine', () => ({ liveEngine: engine, preloadAudioModules: vi.fn() }));

import { addDrawerItem, fxTargetFor } from '../../src/components/drawer/drawer-actions';
import { drawerItemsForTab, type DrawerItem } from '../../src/components/drawer/preset-catalog';
import { ErrorBoundary } from '../../src/components/ErrorBoundary';
import { PresetDrawer } from '../../src/components/PresetDrawer';
import { SmartGuidePill } from '../../src/components/SmartGuidePill';
import { fxChipText } from '../../src/components/tracks/TrackCell';
import { playheadGridColumn } from '../../src/components/tracks/TracksScreen';
import { BOOT_LABELS, CRASH_LABELS, DRAWER_LABELS } from '../../src/components/ui-labels';
import type { PatchDocument } from '../../src/model/schema';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';
import { applyBootResult, resolveBootDocument, startAutosave, warnOnceOnSaveFailure } from '../../src/store/boot';
import { GUIDE_DISMISS_KEY, GUIDE_DISMISS_LIMIT, readDismissCount, useGuidePrefs } from '../../src/store/guide-prefs';
import { NEW_SONG_LABELS } from '../../src/store/new-song';
import { BACKUP_STORAGE_KEY, STORAGE_KEY } from '../../src/store/persistence';
import { usePatchStore } from '../../src/store/usePatchStore';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const store = () => usePatchStore.getState();

function rigDoc(id: string): PatchDocument {
  const rig = STARTER_RIGS.find((r) => r.id === id);
  if (!rig) throw new Error(`missing rig ${id}`);
  return rig.build();
}

function resetStoreToRig(id: string): void {
  usePatchStore.setState({
    doc: rigDoc(id),
    past: [],
    future: [],
    selectedNodeId: null,
    selectedNodeIds: [],
    hoveredNodeId: null,
    toast: null,
  });
}

/** A Storage stand-in that keeps everything in a Map; setItem can be made to fail like a full quota. */
function fakeStorage(entries: Record<string, string> = {}, failWrites = false): Storage {
  const data = new Map(Object.entries(entries));
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    removeItem: (key: string) => {
      data.delete(key);
    },
    setItem: (key: string, value: string) => {
      if (failWrites) throw new DOMException('quota', 'QuotaExceededError');
      data.set(key, value);
    },
  };
}

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function mount(element: ReactElement): HTMLDivElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(element));
  return container;
}

function all(selector: string): HTMLElement[] {
  return [...(container?.querySelectorAll<HTMLElement>(selector) ?? [])];
}

function click(element: Element): void {
  act(() => {
    (element as HTMLElement).click();
  });
}

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  container?.remove();
  container = null;
  vi.restoreAllMocks();
});

describe('New empty song', () => {
  it('keeps tempo, key, scale and swing and gives one 8-bar part plus the master', () => {
    resetStoreToRig('acid-peak');
    const before = store().doc;
    act(() => store().newProject());
    const fresh = store().doc;

    expect(fresh.meta.bpm).toBe(before.meta.bpm);
    expect(fresh.meta.rootNote).toBe(before.meta.rootNote);
    expect(fresh.meta.scale).toBe(before.meta.scale);
    expect(fresh.meta.swing).toBe(before.meta.swing);
    expect(fresh.stageOrder).toHaveLength(1);
    const parts = fresh.nodes.filter((node) => node.kind === 'stage');
    expect(parts).toHaveLength(1);
    expect(parts[0]).toMatchObject({ label: NEW_SONG_LABELS.part, bars: 8 });
    expect(fresh.nodes.filter((node) => node.kind === 'master')).toHaveLength(1);
    expect(fresh.nodes.filter((node) => node.kind === 'sound' || node.kind === 'fx')).toEqual([]);
    expect(fresh.transport.activeStageId).toBe(parts[0].id);
    expect(store().toast?.text).toBe(NEW_SONG_LABELS.toast);

    act(() => store().undo());
    expect(store().doc.nodes).toHaveLength(before.nodes.length);
  });
});

describe('FX + Add', () => {
  const fxItem = (): DrawerItem => {
    const item = drawerItemsForTab('fx', 'main', []).find((entry) => entry.kind === 'fx');
    if (!item) throw new Error('no FX in the drawer');
    return item;
  };

  it('goes right after the selected sound and plays in its parts', () => {
    resetStoreToRig('berlin-warehouse');
    const doc = store().doc;
    const sounds = doc.nodes.filter((node) => node.kind === 'sound');
    const picked = sounds[0];
    act(() => store().setSelectedNodes([picked.id]));
    expect(fxTargetFor(store().doc, store().selectedNodeId)?.id).toBe(picked.id);

    const [fxId] = addDrawerItem(fxItem(), 'main', picked.id);
    const after = store().doc;
    expect(after.edges.some((edge) => edge.source === picked.id && edge.target === fxId)).toBe(true);
    expect(store().selectedNodeId).toBe(fxId);
    expect(store().past).toHaveLength(1);
  });

  it('without a selection goes after the sound added last; with no sounds it stays on the stage', () => {
    resetStoreToRig('berlin-warehouse');
    const sounds = store().doc.nodes.filter((node) => node.kind === 'sound');
    expect(fxTargetFor(store().doc, null)?.id).toBe(sounds[sounds.length - 1].id);

    resetStoreToRig('empty-guided');
    expect(fxTargetFor(store().doc, null)).toBeNull();
  });

  it('the drawer names the target sound on the FX + button and adds after it', () => {
    resetStoreToRig('berlin-warehouse');
    const picked = store().doc.nodes.filter((node) => node.kind === 'sound')[1];
    act(() => store().setSelectedNodes([picked.id]));
    mount(createElement(PresetDrawer));
    click(all('[role="tab"]').find((tab) => tab.textContent === DRAWER_LABELS.tabs.fx) as HTMLElement);
    const add = all('.preset-item[data-kind="fx"] [data-action="add"]')[0] as HTMLButtonElement;
    expect(add.getAttribute('aria-label')).toBe(DRAWER_LABELS.addFxTo(picked.label));
    click(add);
    const fxId = store().selectedNodeId as string;
    expect(store().doc.edges.some((edge) => edge.source === picked.id && edge.target === fxId)).toBe(true);
  });
});

describe('TRACKS playhead and cells', () => {
  it('the playhead spans exactly the playing part column (column 1 is the row names)', () => {
    expect(playheadGridColumn(0)).toBe('2 / span 1');
    expect(playheadGridColumn(3)).toBe('5 / span 1');
  });

  it('the FX chip only names FX versions, never the clean sound', () => {
    const clean = { tapId: 'kick', fxLabels: [], clean: true, shared: false };
    const delayed = { tapId: 'fx-1', fxLabels: ['Tape Delay'], clean: false, shared: false };
    expect(fxChipText([clean])).toBe('');
    expect(fxChipText([clean, delayed])).toContain('Tape Delay');
    expect(fxChipText([clean, delayed])).not.toContain('CLEAN');
  });
});

describe('guide strip dismissals', () => {
  beforeEach(() => {
    window.localStorage.removeItem(GUIDE_DISMISS_KEY);
    useGuidePrefs.getState().resetDismiss();
  });

  it(`stays hidden after ${GUIDE_DISMISS_LIMIT} closes, across visits, until it is asked back`, () => {
    resetStoreToRig('empty-guided');
    mount(createElement(SmartGuidePill));
    click(all('[data-action="guide-dismiss"]')[0]);
    expect(readDismissCount(window.localStorage)).toBe(1);

    act(() => store().setActiveStage('main'));
    expect(all('.smart-guide')).toHaveLength(1);
    click(all('[data-action="guide-dismiss"]')[0]);
    expect(window.localStorage.getItem(GUIDE_DISMISS_KEY)).toBe(String(GUIDE_DISMISS_LIMIT));

    act(() => store().setActiveStage('build'));
    expect(all('.smart-guide')).toHaveLength(0);

    act(() => useGuidePrefs.getState().resetDismiss());
    expect(all('.smart-guide')).toHaveLength(1);
    expect(window.localStorage.getItem(GUIDE_DISMISS_KEY)).toBeNull();
  });

  it('shows the fallback in its place while muted', () => {
    window.localStorage.setItem(GUIDE_DISMISS_KEY, String(GUIDE_DISMISS_LIMIT));
    act(() => useGuidePrefs.setState({ dismissCount: readDismissCount(window.localStorage) }));
    resetStoreToRig('empty-guided');
    mount(createElement(SmartGuidePill, { fallback: createElement('span', { className: 'fallback-hint' }) }));
    expect(all('.smart-guide')).toHaveLength(0);
    expect(all('.fallback-hint')).toHaveLength(1);
  });
});

describe('saving safely', () => {
  it('warns once when autosave fails, and again only after a save worked', () => {
    const warn = vi.fn();
    const results = [false, false, true, false];
    const save = warnOnceOnSaveFailure(() => results.shift() ?? true, warn);
    const doc = rigDoc('berlin-warehouse');
    save(doc);
    save(doc);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(BOOT_LABELS.autosaveFailed);
    save(doc);
    save(doc);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('a full browser storage shows the autosave toast once', () => {
    resetStoreToRig('berlin-warehouse');
    const stop = startAutosave(fakeStorage({}, true));
    act(() => store().updateMeta({ bpm: store().doc.meta.bpm + 1 }));
    act(() => window.dispatchEvent(new Event('pagehide')));
    expect(store().toast).toMatchObject({ kind: 'warn', text: BOOT_LABELS.autosaveFailed });

    act(() => store().clearToast());
    act(() => store().updateMeta({ bpm: store().doc.meta.bpm + 1 }));
    act(() => window.dispatchEvent(new Event('pagehide')));
    expect(store().toast).toBeNull();
    stop();
  });

  it('an unreadable saved set is copied aside before a starter set opens', () => {
    const storage = fakeStorage({ [STORAGE_KEY]: '{"not":"a set"' });
    const result = resolveBootDocument({ hash: '', storage });
    expect(result.source).toBe('starter');
    expect(result.backedUp).toBe(true);
    expect(storage.getItem(BACKUP_STORAGE_KEY)).toBe('{"not":"a set"');
    const target = { loadDocument: vi.fn(), showToast: vi.fn() };
    applyBootResult(result, target);
    expect(target.showToast).toHaveBeenCalledWith('warn', BOOT_LABELS.savedUnreadable);
  });
});

describe('crash guard', () => {
  function Broken(): never {
    throw new Error('render failed');
  }

  it('shows a way back instead of a blank page', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const onReload = vi.fn();
    mount(createElement(ErrorBoundary, { onReload, children: createElement(Broken) }));
    const alert = all('[role="alert"]')[0];
    expect(alert.textContent).toContain(CRASH_LABELS.title);
    const reload = all('.crash-actions button').find((button) => button.textContent === CRASH_LABELS.reload);
    click(reload as HTMLElement);
    expect(onReload).toHaveBeenCalledTimes(1);
    expect(all('.crash-actions button').map((button) => button.textContent)).toContain(CRASH_LABELS.download);
  });
});
