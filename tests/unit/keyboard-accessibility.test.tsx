import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReactFlowProvider } from '@xyflow/react';
import { DesktopNotice } from '../../src/components/DesktopNotice';
import { StageNodeCard } from '../../src/components/nodes/StageNodeCard';
import { KeyControl, RigPicker } from '../../src/components/transport-controls';
import { liveEngine } from '../../src/audio/live-engine';
import type { StageNode } from '../../src/model/schema';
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
  it('changing key, scale or starter set leaves the select focused', () => {
    act(() => usePatchStore.getState().loadRig('berlin-warehouse'));
    const host = mount(<><KeyControl /><RigPicker /></>);
    for (const [label, value] of [['Root note', 'A'], ['Scale', 'dorian'], ['Starter set', 'acid-peak']]) {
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

  it('a native Stage launch button queues the stage once while playing', () => {
    usePatchStore.getState().loadRig('berlin-warehouse');
    const node = usePatchStore.getState().doc.nodes.find((entry) => entry.id === 'build') as StageNode;
    vi.spyOn(liveEngine, 'isPlaying').mockReturnValue(true);
    const queue = vi.spyOn(liveEngine, 'queueStage').mockImplementation(() => undefined);
    const host = mount(<ReactFlowProvider><StageNodeCard
      id={node.id} type="stage" data={{ node, order: 1, focused: false, hovered: false, queued: false, energy: 0, presentRoles: [], missingRoles: [] }}
      dragging={false} selected={false} isConnectable={true} zIndex={0} selectable={true} deletable={true}
      draggable={true} positionAbsoluteX={0} positionAbsoluteY={0}
    /></ReactFlowProvider>);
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
