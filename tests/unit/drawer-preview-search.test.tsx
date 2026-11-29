import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** The drawer previews through the live engine; no real audio in unit tests. */
const engine = vi.hoisted(() => ({
  previewPreset: vi.fn((..._args: unknown[]) => Promise.resolve()),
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

import { previewState } from '../../src/audio/preview-state';
import { useDrawerUi } from '../../src/components/drawer/drawer-ui';
import { PresetDrawer } from '../../src/components/PresetDrawer';
import { resolveStudioKey } from '../../src/components/shortcuts/studio-keys';
import { DRAWER_LABELS } from '../../src/components/ui-labels';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';
import { usePatchStore } from '../../src/store/usePatchStore';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function resetStore(): void {
  const rig = STARTER_RIGS.find((r) => r.id === 'berlin-warehouse');
  if (!rig) throw new Error('missing rig');
  usePatchStore.setState({ doc: rig.build(), past: [], future: [], selectedNodeId: null, hoveredNodeId: null, toast: null });
}

function mountDrawer(): void {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(createElement(PresetDrawer)));
}

function q<T extends HTMLElement = HTMLElement>(selector: string): T {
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

function row(id: string): HTMLElement {
  return q(`.preset-item[data-preset-id="${id}"]`);
}

function previewButton(id: string): HTMLButtonElement {
  return row(id).querySelector('[data-action="preview"]') as HTMLButtonElement;
}

/** Types into the search box the way React hears it. */
function typeSearch(text: string): void {
  const input = q<HTMLInputElement>('#drawer-search');
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  act(() => {
    setter?.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function pressKey(target: HTMLElement, key: string): void {
  act(() => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
}

beforeEach(() => {
  resetStore();
  useDrawerUi.setState({ collapsed: false, searchFocusTick: 0 });
  act(() => previewState.end());
  engine.previewPreset.mockReset();
  engine.stopPreview.mockReset();
  // Like the real engine: the bar gets scheduled, then the call resolves.
  engine.previewPreset.mockImplementation(() => {
    previewState.scheduled(2);
    return Promise.resolve();
  });
});

afterEach(() => {
  act(() => previewState.end());
  act(() => root?.unmount());
  root = null;
  container?.remove();
  container = null;
});

describe('preset preview button', () => {
  it('turns into a lit stop button while the row plays, and a second click stops it', async () => {
    mountDrawer();
    click(all('[role="tab"]')[1]);
    click(previewButton('kick-warehouse-909'));
    await act(async () => undefined);

    const button = previewButton('kick-warehouse-909');
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(button.textContent).toBe(DRAWER_LABELS.stopPreview);
    expect(button.getAttribute('aria-label')).toBe(DRAWER_LABELS.stopPreviewLabel(row('kick-warehouse-909').querySelector('.preset-name')?.textContent ?? ''));
    expect(row('kick-warehouse-909').classList.contains('is-previewing')).toBe(true);
    expect(row('kick-warehouse-909').dataset.preview).toBe('playing');
    expect(row('kick-warehouse-909').querySelector('.preview-bars')).not.toBeNull();

    click(previewButton('kick-warehouse-909'));
    expect(engine.stopPreview).toHaveBeenCalledTimes(1);
    expect(engine.previewPreset).toHaveBeenCalledTimes(1);
    expect(previewButton('kick-warehouse-909').getAttribute('aria-pressed')).toBe('false');
    expect(previewButton('kick-warehouse-909').textContent).toBe(DRAWER_LABELS.preview);
    expect(row('kick-warehouse-909').classList.contains('is-previewing')).toBe(false);
  });

  it('plays one row at a time: a new preview replaces the lit one', async () => {
    mountDrawer();
    click(all('[role="tab"]')[1]);
    const [first, second] = all('.preset-item[data-preset-id]').map((el) => el.dataset.presetId ?? '');
    click(previewButton(first));
    click(previewButton(second));
    await act(async () => undefined);

    expect(engine.stopPreview).toHaveBeenCalledTimes(1);
    expect(engine.previewPreset).toHaveBeenCalledTimes(2);
    expect(all('.preset-item.is-previewing').map((el) => el.dataset.presetId)).toEqual([second]);
  });

  it('a preview that fails goes dark again and says so', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    engine.previewPreset.mockImplementation(() => Promise.reject(new Error('no audio')));
    mountDrawer();
    click(all('[role="tab"]')[1]);
    click(previewButton('kick-warehouse-909'));
    await act(async () => undefined);

    expect(row('kick-warehouse-909').dataset.preview).toBe('idle');
    expect(usePatchStore.getState().toast?.text).toBe(DRAWER_LABELS.previewFailed);
  });
});

describe('preset search', () => {
  it('filters every preset from Suggested, counts the matches and Esc clears the box', () => {
    mountDrawer();
    const before = all('.preset-item').length;
    typeSearch('kick');
    const names = all('.preset-item .preset-name').map((el) => el.textContent ?? '');
    expect(names.length).toBeGreaterThan(0);
    expect(names[0].toLowerCase()).toContain('kick');
    expect(q('.drawer-count').textContent).toBe(DRAWER_LABELS.matches(names.length));

    pressKey(q('#drawer-search'), 'Escape');
    expect(q<HTMLInputElement>('#drawer-search').value).toBe('');
    expect(all('.preset-item')).toHaveLength(before);
    expect(all('.drawer-count')).toHaveLength(0);
  });

  it('shows a clear empty state, and offers the matches in other chips', () => {
    mountDrawer();
    typeSearch('zzzz nothing');
    expect(all('.preset-item')).toHaveLength(0);
    expect(q('.drawer-empty.is-search').textContent).toContain(DRAWER_LABELS.noMatch('zzzz nothing'));
    click(q('.drawer-empty [data-action="clear-search"]'));
    expect(q<HTMLInputElement>('#drawer-search').value).toBe('');

    click(all('[role="tab"]')[1]);
    typeSearch('pad');
    const offer = q('[data-action="search-everywhere"]');
    click(offer);
    expect(all('[role="tab"]')[0].getAttribute('aria-selected')).toBe('true');
    expect(all('.preset-item').length).toBeGreaterThan(0);
  });

  it('Drums lists its rows under role headings', () => {
    mountDrawer();
    click(all('[role="tab"]')[1]);
    const heads = all('.drawer-group-head').map((el) => el.dataset.group);
    expect(heads.length).toBeGreaterThan(1);
    expect(heads[0]).toBe('kick');
  });

  it('"/" asks for the search box, and the box takes the keyboard', () => {
    expect(resolveStudioKey({ key: '/', code: 'Slash', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, repeat: false }, document.body)).toEqual({ kind: 'search' });
    mountDrawer();
    act(() => useDrawerUi.getState().focusSearch());
    expect(document.activeElement?.id).toBe('drawer-search');
  });
});
