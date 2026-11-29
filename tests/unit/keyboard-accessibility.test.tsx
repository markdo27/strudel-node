import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DesktopNotice } from '../../src/components/DesktopNotice';
import { StageHeader } from '../../src/components/tracks/StageHeader';
import { stageSpans } from '../../src/model/arrangement';
import { KeyControl } from '../../src/components/transport-controls';
import { SetMenu } from '../../src/components/SetMenu';
import { liveEngine } from '../../src/audio/live-engine';
import { usePatchStore } from '../../src/store/usePatchStore';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('keyboard accessibility regressions', () => {
  it('changing key or scale leaves the select focused', () => {
    act(() => usePatchStore.getState().loadRig('berlin-warehouse'));
    const host = mount(<KeyControl />);
    for (const [label, value] of [['Root note', 'A'], ['Scale', 'dorian']]) {
      const select = host.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
      select.focus();
      act(() => {
        select.value = value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      });
      expect(document.activeElement).toBe(select);
      expect(select.value).toBe(value);
    }
  });

  it('the SET menu opens from the keyboard, loads a starter set and gives focus back', () => {
    act(() => usePatchStore.getState().loadRig('berlin-warehouse'));
    // The menu renders into document.body, so the top bar can never clip it.
    const host = mount(<SetMenu />);
    const button = host.querySelector<HTMLButtonElement>('.set-menu-btn')!;
    button.focus();
    act(() => {
      button.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    });
    const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
    expect(menu).not.toBeNull();
    expect(document.activeElement?.getAttribute('role')).toBe('menuitem');
    const checked = document.querySelector('[role="menuitemradio"][aria-checked="true"]');
    expect(checked?.textContent).toContain('Berlin');
    const acid = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')].find((item) =>
      item.title.length > 0 && item.textContent?.toLowerCase().includes('acid'),
    )!;
    act(() => acid.click());
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(button);
    expect(usePatchStore.getState().doc.meta.name.toLowerCase()).toContain('acid');
  });

  it('Escape closes the SET menu and returns focus to its button', () => {
    const host = mount(<SetMenu />);
    const button = host.querySelector<HTMLButtonElement>('.set-menu-btn')!;
    act(() => button.click());
    const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
    act(() => {
      menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it('a native Stage launch button in TRACKS queues the stage once while playing', () => {
    usePatchStore.getState().loadRig('berlin-warehouse');
    const doc = usePatchStore.getState().doc;
    const { spans } = stageSpans(doc);
    const index = spans.findIndex((span) => span.id === 'build');
    vi.spyOn(liveEngine, 'isPlaying').mockReturnValue(true);
    const queue = vi.spyOn(liveEngine, 'queueStage').mockImplementation(() => undefined);
    const host = mount(<StageHeader
      span={spans[index]} index={index} count={spans.length} energy={2}
      focused={false} queued={false} stageOrder={doc.stageOrder}
    />);
    const button = host.querySelector<HTMLButtonElement>('button[aria-label="Launch BUILD"]')!;
    expect(button.tagName).toBe('BUTTON');
    act(() => button.click());
    expect(usePatchStore.getState().doc.transport.activeStageId).toBe('build');
    expect(queue).toHaveBeenCalledExactlyOnceWith('build');
    const select = host.querySelector<HTMLSelectElement>('select')!;
    select.focus();
    act(() => { select.value = '4'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(document.activeElement).toBe(select);
    expect(queue).toHaveBeenCalledTimes(1);
    expect(usePatchStore.getState().doc.nodes.find((n) => n.id === 'build')).toMatchObject({ bars: 4 });
  });

  it('the small-screen notice traps Tab and programmatic focus, then restores focus', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    const previous = document.createElement('button');
    document.body.appendChild(previous);
    previous.focus();
    const host = mount(<DesktopNotice />);
    const proceed = host.querySelector<HTMLButtonElement>('.desktop-notice button')!;
    expect(document.activeElement).toBe(proceed);
    for (const shiftKey of [true, false]) {
      const event = new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true });
      act(() => proceed.dispatchEvent(event));
      expect(event.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(proceed);
    }
    previous.focus();
    expect(document.activeElement).toBe(proceed);
    act(() => proceed.click());
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(previous);
  });
});
