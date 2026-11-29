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

import { ExportModal } from '../../src/components/ExportModal';
import { DRAWER_TABS, drawerItemsForTab, missingRolesForStage } from '../../src/components/drawer/preset-catalog';
import { cableGeometries } from '../../src/components/graph/canvas-hooks';
import { applyDropPlan, planPresetDrop } from '../../src/components/graph/preset-drop';
import { PresetDrawer } from '../../src/components/PresetDrawer';
import { SmartGuidePill } from '../../src/components/SmartGuidePill';
import { DRAWER_LABELS, EXPORT_LABELS, GUIDE_LABELS } from '../../src/components/ui-labels';
import type { PatchDocument } from '../../src/model/schema';
import { SOUND_PRESETS } from '../../src/presets/sound-presets';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';
import { TRANSITION_KITS, getSuggestedPresetsForStage } from '../../src/presets/transition-kits';
import { removeNodesFromDoc } from '../../src/store/bulk-remove';
import { decodePatchFromHash, serializePatchJson } from '../../src/store/persistence';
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
    hoveredNodeId: null,
    toast: null,
  });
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

function rerender(element: ReactElement | null): void {
  act(() => root?.render(element));
}

function q<T extends Element = HTMLElement>(selector: string): T {
  const found = container?.querySelector<T>(selector) ?? null;
  if (!found) throw new Error(`nothing matches ${selector}`);
  return found;
}

function all(selector: string): HTMLElement[] {
  return [...(container?.querySelectorAll<HTMLElement>(selector) ?? [])];
}

function click(element: Element): void {
  act(() => {
    (element as HTMLElement).click();
  });
}

function presetIds(): string[] {
  return all('.preset-item[data-preset-id]').map((el) => el.dataset.presetId ?? '');
}

/** Polls (inside act) until the condition holds, for work that settles on a later tick. */
async function waitFor(condition: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (condition()) return;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
  }
  throw new Error('condition never became true');
}

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  container?.remove();
  container = null;
});

describe('contextual preset suggestions', () => {
  it('surfaces Build-Up Tension Kit when focused on BUILD without tension', () => {
    const items = getSuggestedPresetsForStage('build', ['tension']);
    expect(items.some((i) => i.id === 'build-tension')).toBe(true);
  });
  it('surfaces Atmospheric Break Kit when focused on BREAK without space', () => {
    const items = getSuggestedPresetsForStage('break', ['space']);
    expect(items.some((i) => i.id === 'atmospheric-break')).toBe(true);
  });
});

describe('preset drawer catalog', () => {
  const soundIds = (types: string[]) =>
    SOUND_PRESETS.filter((p) => p.kind === 'sound' && types.includes(p.soundType)).map((p) => p.id);

  it('has the five tabs in order', () => {
    expect(DRAWER_TABS).toEqual(['suggested', 'drums', 'synth', 'fx', 'kits']);
  });

  it('each tab only holds its own kind of card', () => {
    expect(drawerItemsForTab('drums', 'main', []).map((i) => i.id)).toEqual(soundIds(['kick', 'hihat', 'snare']));
    expect(drawerItemsForTab('synth', 'main', []).map((i) => i.id)).toEqual(
      soundIds(['acid303', 'subBass', 'darkPad']),
    );
    const fx = drawerItemsForTab('fx', 'main', []);
    expect(fx.map((i) => i.id)).toEqual(SOUND_PRESETS.filter((p) => p.kind === 'fx').map((p) => p.id));
    expect(fx.every((i) => i.kind === 'fx' && i.tag === DRAWER_LABELS.fxTag && i.previewPresetId === null)).toBe(
      true,
    );
    const kits = drawerItemsForTab('kits', 'main', []);
    expect(kits.map((i) => i.id)).toEqual(TRANSITION_KITS.map((k) => k.id));
    expect(kits.every((i) => i.kind === 'kit' && i.tag === DRAWER_LABELS.kitTag)).toBe(true);
  });

  it('a kit previews its first sound', () => {
    const kit = drawerItemsForTab('kits', 'build', []).find((i) => i.id === 'build-tension');
    expect(kit?.previewPresetId).toBe('snare-build-roll');
  });

  it('suggested follows the stage and its missing parts, kits first, eight at most', () => {
    const build = drawerItemsForTab('suggested', 'build', ['tension']);
    expect(build[0].id).toBe('build-tension');
    expect(build.length).toBeLessThanOrEqual(8);
    expect(missingRolesForStage('main', new Set(['pulse', 'top']))).toEqual(['perc', 'bass', 'space']);
  });
});

describe('preset drawer', () => {
  beforeEach(() => {
    engine.previewPreset.mockClear();
  });

  it('FOR: follows the focused stage and Suggested follows it', () => {
    resetStoreToRig('empty-guided');
    mount(createElement(PresetDrawer));
    expect(q('.drawer-for').textContent).toBe(DRAWER_LABELS.forStage('INTRO'));

    act(() => store().setActiveStage('build'));
    expect(q('.drawer-for').textContent).toBe(DRAWER_LABELS.forStage('BUILD'));
    expect(presetIds()[0]).toBe('build-tension');

    act(() => store().setActiveStage('break'));
    expect(presetIds()).toContain('atmospheric-break');
    expect(presetIds()).not.toContain('build-tension');
  });

  it('tabs switch by click and by arrow keys', () => {
    resetStoreToRig('berlin-warehouse');
    mount(createElement(PresetDrawer));
    const tabs = all('[role="tab"]');
    expect(tabs.map((t) => t.textContent)).toEqual([
      DRAWER_LABELS.tabs.suggested,
      DRAWER_LABELS.tabs.drums,
      DRAWER_LABELS.tabs.synth,
      DRAWER_LABELS.tabs.fx,
      DRAWER_LABELS.tabs.kits,
    ]);
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');

    click(tabs[4]);
    expect(all('[role="tab"]')[4].getAttribute('aria-selected')).toBe('true');
    expect(presetIds()).toEqual(TRANSITION_KITS.map((k) => k.id));

    act(() => {
      all('[role="tab"]')[4].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    const wrapped = all('[role="tab"]')[0];
    expect(wrapped.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(wrapped);

    act(() => {
      wrapped.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    });
    expect(all('[role="tab"]')[4].getAttribute('aria-selected')).toBe('true');
    expect(q('[role="tabpanel"]').getAttribute('aria-labelledby')).toBe(all('[role="tab"]')[4].id);
  });

  it('+ Add places one card wired into the focused stage as one undo step', () => {
    resetStoreToRig('berlin-warehouse');
    mount(createElement(PresetDrawer));
    const before = store().doc;
    const first = all('.preset-item[data-kind="sound"]')[0];
    const addButton = first.querySelector<HTMLButtonElement>('[data-action="add"]');
    expect(addButton?.getAttribute('aria-label')).toBe(DRAWER_LABELS.addTo('MAIN'));
    expect(addButton?.textContent).toBe(DRAWER_LABELS.add);
    click(addButton as HTMLButtonElement);

    const after = store().doc;
    expect(after.nodes).toHaveLength(before.nodes.length + 1);
    const newId = store().selectedNodeId as string;
    expect(after.edges.some((e) => e.source === newId && e.target === 'main')).toBe(true);
    expect(store().past).toHaveLength(1);
  });

  it('+ Add on a kit adds all its cards as one undo step', () => {
    resetStoreToRig('empty-guided');
    act(() => store().setActiveStage('build'));
    mount(createElement(PresetDrawer));
    const nodesBefore = store().doc.nodes.length;
    const kit = q('.preset-item[data-preset-id="build-tension"]');
    click(kit.querySelector('[data-action="add"]') as HTMLButtonElement);
    expect(store().doc.nodes).toHaveLength(nodesBefore + 2);
    expect(store().past).toHaveLength(1);
    act(() => store().undo());
    expect(store().doc.nodes).toHaveLength(nodesBefore);
  });

  it('Preview plays one bar through the engine; FX cards cannot preview', () => {
    resetStoreToRig('berlin-warehouse');
    mount(createElement(PresetDrawer));
    click(all('[role="tab"]')[1]);
    const kick = q('.preset-item[data-preset-id="kick-warehouse-909"]');
    click(kick.querySelector('[data-action="preview"]') as HTMLButtonElement);
    const { bpm, rootNote, scale } = store().doc.meta;
    expect(engine.previewPreset).toHaveBeenCalledWith('kick-warehouse-909', bpm, rootNote, scale);

    click(all('[role="tab"]')[3]);
    const fxPreview = all('[data-action="preview"]')[0] as HTMLButtonElement;
    expect(fxPreview.disabled).toBe(true);
    expect(fxPreview.title).toBe(DRAWER_LABELS.previewFxTitle);
  });

  it('cards drag with their preset id', () => {
    resetStoreToRig('berlin-warehouse');
    mount(createElement(PresetDrawer));
    const item = all('.preset-item[data-preset-id]')[0];
    expect(item.getAttribute('draggable')).toBe('true');
    const setData = vi.fn();
    const event = new Event('dragstart', { bubbles: true }) as Event & { dataTransfer: unknown };
    event.dataTransfer = { setData, effectAllowed: 'none' };
    act(() => {
      item.dispatchEvent(event);
    });
    expect(setData).toHaveBeenCalledWith('application/x-strudel-preset', item.dataset.presetId);
  });

  it('collapses to a slim rail and opens again', () => {
    resetStoreToRig('berlin-warehouse');
    mount(createElement(PresetDrawer));
    const collapse = q<HTMLButtonElement>('[data-action="collapse"]');
    expect(collapse.getAttribute('aria-expanded')).toBe('true');
    click(collapse);
    expect(q('.preset-drawer').classList.contains('is-collapsed')).toBe(true);
    expect(all('[role="tab"]')).toHaveLength(0);
    click(q('[data-action="expand"]'));
    expect(all('[role="tab"]')).toHaveLength(5);
  });
});

describe('canvas drop', () => {
  const noSizes = new Map();

  it('a sound dropped on empty canvas lands at the drop point, wired to the focused stage', () => {
    const doc = rigDoc('berlin-warehouse');
    const plan = planPresetDrop(doc, noSizes, 'clap-industrial-909', { x: 260, y: 1100 }, 'main');
    expect(plan).toEqual({
      kind: 'sound',
      presetId: 'clap-industrial-909',
      stageId: 'main',
      position: { x: 260, y: 1100 },
    });
  });

  it('an FX dropped onto a sound card goes right after it and takes over its parts', () => {
    resetStoreToRig('berlin-warehouse');
    const doc = store().doc;
    const isStage = (id: string) => doc.nodes.some((n) => n.id === id && n.kind === 'stage');
    const sound = doc.nodes.find((n) => n.kind === 'sound' && doc.edges.some((e) => e.source === n.id && isStage(e.target)));
    if (!sound || sound.kind !== 'sound') throw new Error('no sound card wired to a stage');
    const stagesBefore = doc.edges
      .filter((e) => e.source === sound.id && doc.nodes.some((n) => n.id === e.target && n.kind === 'stage'))
      .map((e) => e.target)
      .sort();
    const point = { x: sound.position.x + 10, y: sound.position.y + 10 };
    const plan = planPresetDrop(doc, noSizes, 'fx-tape-delay', point, 'main');
    expect(plan).toEqual({ kind: 'attach', presetId: 'fx-tape-delay', afterId: sound.id });
    if (!plan) return;
    const [fxId] = applyDropPlan(plan);
    const after = store().doc;
    expect(after.edges.some((e) => e.source === sound.id && e.target === fxId)).toBe(true);
    const fxStages = after.edges
      .filter((e) => e.source === fxId && after.nodes.some((n) => n.id === e.target && n.kind === 'stage'))
      .map((e) => e.target)
      .sort();
    expect(stagesBefore.length).toBeGreaterThan(0);
    expect(fxStages).toEqual(stagesBefore);
    expect(store().past).toHaveLength(1);
  });

  it('an FX dropped on a cable splices into it', () => {
    const doc = rigDoc('berlin-warehouse');
    const cable = cableGeometries(doc, noSizes).find((c) => c.id === 'edge-1');
    if (!cable) throw new Error('missing cable');
    const mid = { x: (cable.source.x + cable.target.x) / 2, y: (cable.source.y + cable.target.y) / 2 };
    expect(planPresetDrop(doc, noSizes, 'fx-tape-delay', mid, 'main')).toEqual({
      kind: 'splice',
      presetId: 'fx-tape-delay',
      edgeId: 'edge-1',
    });
  });

  it('an FX dropped far from anything lands free', () => {
    const doc = rigDoc('berlin-warehouse');
    expect(planPresetDrop(doc, noSizes, 'fx-tape-delay', { x: 200, y: 1400 }, 'main')).toEqual({
      kind: 'fx',
      presetId: 'fx-tape-delay',
      stageId: undefined,
      position: { x: 200, y: 1400 },
    });
  });

  it('unknown ids do nothing', () => {
    expect(planPresetDrop(rigDoc('berlin-warehouse'), noSizes, 'nope', { x: 0, y: 0 }, 'main')).toBeNull();
  });

  it('applying a drop adds the card at the drop point as one undo step', () => {
    resetStoreToRig('berlin-warehouse');
    const plan = planPresetDrop(store().doc, noSizes, 'clap-industrial-909', { x: 260, y: 1100 }, 'main');
    if (!plan) throw new Error('no plan');
    const [id] = applyDropPlan(plan);
    const node = store().doc.nodes.find((n) => n.id === id);
    expect(node?.position).toEqual({ x: 260, y: 1100 });
    expect(store().doc.edges.some((e) => e.source === id && e.target === 'main')).toBe(true);
    expect(store().past).toHaveLength(1);
  });

  it('a kit dropped on the canvas starts at the drop point, wired to the focused stage, one undo step', () => {
    resetStoreToRig('empty-guided');
    const plan = planPresetDrop(store().doc, noSizes, 'build-tension', { x: 150, y: 1200 }, 'build');
    expect(plan).toEqual({ kind: 'kit', kitId: 'build-tension', stageId: 'build', position: { x: 150, y: 1200 } });
    if (!plan) return;
    const ids = applyDropPlan(plan);
    expect(ids).toHaveLength(2);
    const first = store().doc.nodes.find((n) => n.id === ids[0]);
    const second = store().doc.nodes.find((n) => n.id === ids[1]);
    expect(first?.position).toEqual({ x: 150, y: 1200 });
    expect(second?.position.y).toBe(1200);
    expect(second?.position.x).toBeGreaterThan(150);
    expect(store().doc.edges.some((e) => e.source === ids[1] && e.target === 'build')).toBe(true);
    expect(store().past).toHaveLength(1);
  });
});

describe('smart guide pill', () => {
  it('shows one hint for the focused stage and its quick-add button adds the preset', () => {
    resetStoreToRig('empty-guided');
    mount(createElement(SmartGuidePill));
    expect(all('.smart-guide')).toHaveLength(1);
    expect(all('.sg-text')).toHaveLength(1);
    expect(q('.sg-tag').textContent).toBe(GUIDE_LABELS.tag('INTRO'));
    const cta = q<HTMLButtonElement>('[data-action="guide-add"]');
    expect(cta.textContent).toBe('Add 909 Kick to INTRO');

    const before = store().doc.nodes.length;
    click(cta);
    expect(store().doc.nodes).toHaveLength(before + 1);
    const kickId = store().selectedNodeId as string;
    expect(store().doc.edges.some((e) => e.source === kickId && e.target === 'intro')).toBe(true);
    expect(store().past).toHaveLength(1);
    expect(q('[data-action="guide-add"]').textContent).not.toBe('Add 909 Kick to INTRO');
  });

  it('dismissing hides the hint until the guide has something new to say', () => {
    resetStoreToRig('empty-guided');
    mount(createElement(SmartGuidePill));
    click(q('[data-action="guide-dismiss"]'));
    expect(all('.smart-guide')).toHaveLength(0);

    act(() => store().setHoveredNode('master'));
    expect(all('.smart-guide')).toHaveLength(0);

    act(() => store().setActiveStage('main'));
    expect(all('.smart-guide')).toHaveLength(1);
    expect(q('.sg-tag').textContent).toBe(GUIDE_LABELS.tag('MAIN'));
  });

  it('a kit hint adds the whole kit in one step', () => {
    resetStoreToRig('hypnotic-minimal');
    // Every starter BUILD ships with a snare roll now; take it out so the BUILD lacks tension.
    usePatchStore.setState({ doc: removeNodesFromDoc(store().doc, ['roll-min']).doc });
    act(() => store().setActiveStage('build'));
    mount(createElement(SmartGuidePill));
    const before = store().doc.nodes.length;
    const cta = q('[data-action="guide-add"]');
    expect(cta.textContent).toBe('Add Build-Up Tension Kit');
    click(cta);
    expect(store().doc.nodes).toHaveLength(before + 2);
    expect(store().past).toHaveLength(1);
  });
});

describe('export modal basics', () => {
  let opener: HTMLButtonElement;

  beforeEach(() => {
    resetStoreToRig('berlin-warehouse');
    opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
  });
  afterEach(() => {
    opener.remove();
  });

  it('is a modal dialog that takes focus, closes on Escape and gives focus back', () => {
    const onClose = vi.fn();
    mount(createElement(ExportModal, { onClose }));
    const dialog = q('[role="dialog"]');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.contains(document.activeElement)).toBe(true);

    act(() => {
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(null);
    expect(document.activeElement).toBe(opener);
  });

  it('a bad file shows a friendly banner and leaves the set alone', async () => {
    mount(createElement(ExportModal, { onClose: () => undefined }));
    const before = store().doc;
    const input = q<HTMLInputElement>('input[type="file"]');
    const file = new File(['{oops'], 'broken.json', { type: 'application/json' });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    act(() => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await waitFor(() => all('.modal-banner[role="alert"]').length === 1);
    expect(q('.modal-banner').textContent).toBe(EXPORT_LABELS.badFile);
    expect(store().doc).toBe(before);
    expect(store().past).toHaveLength(0);
    expect(store().toast).toBeNull();
  });

  it('a JSON file that is not a set gets its own message', async () => {
    mount(createElement(ExportModal, { onClose: () => undefined }));
    const before = store().doc;
    const input = q<HTMLInputElement>('input[type="file"]');
    Object.defineProperty(input, 'files', {
      value: [new File(['{"hello": 1}'], 'other.json', { type: 'application/json' })],
      configurable: true,
    });
    act(() => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await waitFor(() => all('.modal-banner[role="alert"]').length === 1);
    expect(q('.modal-banner').textContent).toBe(EXPORT_LABELS.wrongFile);
    expect(store().doc).toBe(before);
  });

  it('a good file loads as one undo step', async () => {
    mount(createElement(ExportModal, { onClose: () => undefined }));
    const input = q<HTMLInputElement>('input[type="file"]');
    const saved = serializePatchJson(rigDoc('acid-peak'));
    Object.defineProperty(input, 'files', {
      value: [new File([saved], 'acid.json', { type: 'application/json' })],
      configurable: true,
    });
    act(() => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await waitFor(() => store().doc.meta.name === 'Acid Peak Hour');
    expect(store().past).toHaveLength(1);
    expect(all('.modal-banner[role="alert"]')).toHaveLength(0);
  });

  it('Save as file downloads the set as .json', () => {
    const createObjectURL = vi.fn(() => 'blob:set');
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    mount(createElement(ExportModal, { onClose: () => undefined }));
    click(q('[data-action="save-file"]'));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const anchor = clickSpy.mock.contexts[0] as HTMLAnchorElement;
    expect(anchor.download).toMatch(/\.json$/);
    clickSpy.mockRestore();
  });

  it('the share link round-trips and is copied to the clipboard', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    mount(createElement(ExportModal, { onClose: () => undefined }));
    click(q('[data-action="share"]'));
    const field = q<HTMLInputElement>('input.share-field');
    expect(field.readOnly).toBe(true);
    const link = new URL(field.value);
    expect(link.hash.startsWith('#patch=')).toBe(true);
    const decoded = decodePatchFromHash(link.hash);
    expect(decoded.ok && decoded.doc.meta.name).toBe('Berlin Warehouse');
    expect(writeText).toHaveBeenCalledWith(field.value);
    await waitFor(() => (container?.textContent ?? '').includes(EXPORT_LABELS.copied));
  });

  it('without a clipboard the link stays visible to copy by hand', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    mount(createElement(ExportModal, { onClose: () => undefined }));
    click(q('[data-action="share"]'));
    expect(q<HTMLInputElement>('input.share-field').value).toContain('#patch=');
    await waitFor(() => (container?.textContent ?? '').includes(EXPORT_LABELS.copyFallback));
  });
});
