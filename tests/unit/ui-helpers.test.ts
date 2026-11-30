import { afterEach, describe, it, expect } from 'vitest';
import {
  canDeleteSelection,
  isEditableTarget,
  isSpaceKey,
  releaseFocusAfterPointerClick,
  resolveShortcut,
  shouldToggleOnSpace,
  type ShortcutKeyEvent,
} from '../../src/components/keyboard';
import { getCableVisualState, CABLE_ACCENT, CABLE_ACTIVE, CABLE_IDLE, CABLE_SELECTED } from '../../src/components/edges/SignalCableEdge';
import { COMPACT_KNOB_LABELS } from '../../src/components/nodes/knob-defs';
import { waveformBarHeights } from '../../src/components/nodes/MasterNodeCard';
import { BPM_MAX, BPM_MIN, parseBpm } from '../../src/components/transport-controls';
import { BPM_SUGGESTED_MAX, BPM_SUGGESTED_MIN, stepBpm } from '../../src/model/tempo';

function key(overrides: Partial<ShortcutKeyEvent>): ShortcutKeyEvent {
  return {
    key: '',
    code: '',
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    repeat: false,
    ...overrides,
  };
}

describe('keyboard shortcuts', () => {
  it('Space plays/stops, but not on key repeat or with modifiers', () => {
    expect(resolveShortcut(key({ key: ' ', code: 'Space' }))).toBe('togglePlay');
    expect(resolveShortcut(key({ key: ' ', code: 'Space', repeat: true }))).toBeNull();
    expect(resolveShortcut(key({ key: ' ', code: 'Space', ctrlKey: true }))).toBeNull();
    expect(isSpaceKey({ key: ' ', code: '' })).toBe(true);
  });

  it('Ctrl/Cmd+Z undoes, Ctrl/Cmd+Shift+Z and Ctrl+Y redo', () => {
    expect(resolveShortcut(key({ key: 'z', code: 'KeyZ', ctrlKey: true }))).toBe('undo');
    expect(resolveShortcut(key({ key: 'z', code: 'KeyZ', metaKey: true }))).toBe('undo');
    expect(resolveShortcut(key({ key: 'Z', code: 'KeyZ', ctrlKey: true, shiftKey: true }))).toBe('redo');
    expect(resolveShortcut(key({ key: 'z', code: 'KeyZ', metaKey: true, shiftKey: true }))).toBe('redo');
    expect(resolveShortcut(key({ key: 'y', code: 'KeyY', ctrlKey: true }))).toBe('redo');
    expect(resolveShortcut(key({ key: 'z', code: 'KeyZ', ctrlKey: true, altKey: true }))).toBeNull();
    expect(resolveShortcut(key({ key: 'z', code: 'KeyZ' }))).toBeNull();
  });

  it('Delete and Backspace remove the selection', () => {
    expect(resolveShortcut(key({ key: 'Delete', code: 'Delete' }))).toBe('delete');
    expect(resolveShortcut(key({ key: 'Backspace', code: 'Backspace' }))).toBe('delete');
    expect(resolveShortcut(key({ key: 'Backspace', code: 'Backspace', metaKey: true }))).toBeNull();
  });

  it('never fires while typing in a form control or editable text', () => {
    const input = document.createElement('input');
    const select = document.createElement('select');
    const textarea = document.createElement('textarea');
    const editable = document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    const insideEditable = document.createElement('span');
    editable.appendChild(insideEditable);
    const button = document.createElement('button');
    document.body.append(input, select, textarea, editable, button);

    expect(isEditableTarget(input)).toBe(true);
    expect(isEditableTarget(select)).toBe(true);
    expect(isEditableTarget(textarea)).toBe(true);
    expect(isEditableTarget(editable)).toBe(true);
    expect(isEditableTarget(insideEditable)).toBe(true);
    expect(isEditableTarget(button)).toBe(false);
    expect(isEditableTarget(document.body)).toBe(false);
    expect(isEditableTarget(window)).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });
});

/** Builds a throwaway DOM tree for one test and removes it afterwards. */
function mount(html: string): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = html;
  document.body.appendChild(host);
  return host;
}

function pick(host: HTMLElement, selector: string): HTMLElement {
  const element = host.querySelector<HTMLElement>(selector);
  if (!element) throw new Error(`test fixture is missing ${selector}`);
  return element;
}

const CANVAS_FIXTURE = `
  <div class="react-flow__pane" id="pane"></div>
  <div class="react-flow__node" tabindex="0" role="group" id="node">
    <div class="node-head" id="head">
      <button type="button" id="mute"><span id="mute-label">M</span></button>
    </div>
    <a href="https://strudel.cc" id="link">Strudel</a>
    <div role="button" tabindex="0" id="fake-button">Fake</div>
    <div class="steps-16"><button type="button" class="st" id="step">1</button></div>
    <input id="input" />
    <input type="range" id="knob" />
    <label id="label">Swing</label>
  </div>
`;

describe('Space only plays from the canvas, never from a focused control', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('toggles play from the page body, the empty canvas, a card, or plain text', () => {
    const host = mount(CANVAS_FIXTURE);
    expect(shouldToggleOnSpace(document.body)).toBe(true);
    expect(shouldToggleOnSpace(pick(host, '#pane'))).toBe(true);
    expect(shouldToggleOnSpace(pick(host, '#node'))).toBe(true);
    expect(shouldToggleOnSpace(pick(host, '#head'))).toBe(true);
    expect(shouldToggleOnSpace(window)).toBe(true);
    expect(shouldToggleOnSpace(null)).toBe(true);
  });

  it('leaves Space to a focused button, link, role=button, or step cell', () => {
    const host = mount(CANVAS_FIXTURE);
    for (const id of ['#mute', '#mute-label', '#link', '#fake-button', '#step']) {
      expect(shouldToggleOnSpace(pick(host, id)), id).toBe(false);
    }
  });

  it('leaves Space to text boxes, sliders and labels', () => {
    const host = mount(CANVAS_FIXTURE);
    for (const id of ['#input', '#knob', '#label']) {
      expect(shouldToggleOnSpace(pick(host, id)), id).toBe(false);
    }
  });

  it('never plays from inside a dialog, or while a modal dialog is open', () => {
    const host = mount(`
      <div role="dialog" aria-modal="true" id="notice">
        <p id="notice-text">Desktop recommended</p>
        <button type="button" id="continue">Continue anyway</button>
      </div>
    `);
    expect(shouldToggleOnSpace(pick(host, '#notice'))).toBe(false);
    expect(shouldToggleOnSpace(pick(host, '#notice-text'))).toBe(false);
    expect(shouldToggleOnSpace(pick(host, '#continue'))).toBe(false);
    expect(shouldToggleOnSpace(document.body)).toBe(false);
  });

  it('a non-modal dialog only blocks Space inside it', () => {
    const host = mount(`<div role="dialog" id="panel"><span id="inside">x</span></div>`);
    expect(shouldToggleOnSpace(pick(host, '#inside'))).toBe(false);
    expect(shouldToggleOnSpace(document.body)).toBe(true);
  });
});

describe('Delete only removes the selection from the canvas', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('deletes when focus is on the body, the canvas, or a card itself', () => {
    const host = mount(CANVAS_FIXTURE);
    expect(canDeleteSelection(document.body, null)).toBe(true);
    expect(canDeleteSelection(document.body, pick(host, '#pane'))).toBe(true);
    expect(canDeleteSelection(document.body, pick(host, '#head'))).toBe(true);
    expect(canDeleteSelection(pick(host, '#pane'), null)).toBe(true);
    expect(canDeleteSelection(pick(host, '#node'), pick(host, '#mute'))).toBe(true);
  });

  it('does not delete while a control inside a card or a text box has focus', () => {
    const host = mount(CANVAS_FIXTURE);
    for (const id of ['#mute', '#mute-label', '#step', '#input', '#knob', '#link', '#fake-button']) {
      expect(canDeleteSelection(pick(host, id), null), id).toBe(false);
    }
  });

  it('does not delete right after clicking a card control that gave focus back', () => {
    const host = mount(CANVAS_FIXTURE);
    expect(canDeleteSelection(document.body, pick(host, '#mute'))).toBe(false);
    expect(canDeleteSelection(document.body, pick(host, '#knob'))).toBe(false);
    expect(canDeleteSelection(null, pick(host, '#step'))).toBe(false);
  });

  it('does not delete while a modal dialog is open', () => {
    mount(`<div role="dialog" aria-modal="true"><button type="button">OK</button></div>`);
    expect(canDeleteSelection(document.body, null)).toBe(false);
  });
});

describe('focus after a click', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('a mouse click hands focus back to the page so Space plays', () => {
    const button = pick(mount('<button type="button" id="b">M</button>'), '#b');
    button.focus();
    releaseFocusAfterPointerClick({ detail: 1, currentTarget: button });
    expect(document.activeElement).not.toBe(button);
  });

  it('a keyboard press (Space or Enter) keeps focus on the control', () => {
    const button = pick(mount('<button type="button" id="b">M</button>'), '#b');
    button.focus();
    releaseFocusAfterPointerClick({ detail: 0, currentTarget: button });
    expect(document.activeElement).toBe(button);
  });
});

describe('cable look', () => {
  it('active cables are a calm grey that pulses; dimmed ones never pulse', () => {
    const active = getCableVisualState({ belongsToActiveStage: true, hovered: false });
    expect(active.stroke).toBe(CABLE_ACTIVE);
    expect(active.stroke).not.toBe(CABLE_ACCENT);
    expect(active.pulse).toBe(true);
    const idle = getCableVisualState({ belongsToActiveStage: false, hovered: false });
    expect(idle.stroke).toBe(CABLE_IDLE);
    expect(idle.pulse).toBe(false);
  });

  it('a cable an FX card is about to splice into is fully lit in the accent', () => {
    const splice = getCableVisualState({ belongsToActiveStage: false, hovered: false, spliceTarget: true });
    expect(splice.opacity).toBe(1);
    expect(splice.stroke).toBe(CABLE_ACCENT);
  });

  it('a selected cable is the one accent cable and stays fully visible', () => {
    const selected = getCableVisualState({ belongsToActiveStage: false, hovered: false, selected: true });
    expect(selected.opacity).toBe(1);
    expect(selected.stroke).toBe(CABLE_SELECTED);
    expect(selected.strokeWidth).toBeGreaterThan(getCableVisualState({ belongsToActiveStage: true, hovered: false }).strokeWidth);
  });

  it('cable colours are theme tokens, never raw hex', () => {
    for (const stroke of [CABLE_ACCENT, CABLE_ACTIVE, CABLE_IDLE, CABLE_SELECTED]) expect(stroke).toMatch(/^var\(--/);
  });
});

describe('compact knob labels', () => {
  it('only uses the musical words from the design brief', () => {
    const allowed = new Set([
      'Punch', 'Rumble', 'Drive', 'Openness', 'Movement', 'Brightness', 'Snap', 'Space',
      'Fill', 'Tone', 'Bite', 'Weight', 'Duck', 'Darkness', 'Motion',
    ]);
    const labels = Object.values(COMPACT_KNOB_LABELS).flat();
    expect(labels.length).toBeGreaterThan(0);
    for (const label of labels) expect(allowed.has(label)).toBe(true);
    for (const list of Object.values(COMPACT_KNOB_LABELS)) expect(list).toHaveLength(3);
  });
});

describe('master meter', () => {
  it('rests at a low idle height without audio', () => {
    expect(waveformBarHeights(null, 4)).toEqual([6, 6, 6, 6]);
    expect(waveformBarHeights(new Float32Array(0), 2)).toEqual([6, 6]);
    expect(waveformBarHeights(null, 0)).toEqual([]);
  });

  it('shows the peak of each slice, clamped to 100%', () => {
    const wave = new Float32Array([0.1, -0.5, 0.2, 0.3, 2, -0.01, 0, 0]);
    expect(waveformBarHeights(wave, 4)).toEqual([50, 30, 100, 6]);
  });
});

describe('tempo box', () => {
  it('rounds and clamps typed tempos, rejects junk', () => {
    expect(parseBpm('128')).toBe(128);
    expect(parseBpm('127.6')).toBe(128);
    expect(parseBpm('300')).toBe(BPM_MAX);
    expect(parseBpm('20')).toBe(BPM_MIN);
    expect(parseBpm('fast')).toBeNull();
    expect(parseBpm('')).toBeNull();
  });

  it('accepts the full 40-240 BPM range the store allows', () => {
    expect(BPM_MIN).toBe(40);
    expect(BPM_MAX).toBe(240);
    expect(parseBpm('300')).toBe(240);
    expect(parseBpm('20')).toBe(40);
    expect(parseBpm('100')).toBe(100);
    expect(parseBpm('170')).toBe(170);
  });

  it('keeps 110-155 only as the suggested range', () => {
    expect(BPM_SUGGESTED_MIN).toBe(110);
    expect(BPM_SUGGESTED_MAX).toBe(155);
  });
});

describe('tempo +/- buttons', () => {
  it('moves exactly one BPM from the current tempo, even outside the suggested range', () => {
    expect(stepBpm(100, 1)).toBe(101);
    expect(stepBpm(100, -1)).toBe(99);
    expect(stepBpm(170, 1)).toBe(171);
    expect(stepBpm(128, -1)).toBe(127);
  });

  it('stops at the edges of the 40-240 range', () => {
    expect(stepBpm(240, 1)).toBe(240);
    expect(stepBpm(40, -1)).toBe(40);
  });

  it('lands on a whole BPM when the set was saved with a fraction', () => {
    expect(stepBpm(127.6, 1)).toBe(129);
    expect(stepBpm(127.4, -1)).toBe(126);
  });

  it('ignores stray spaces instead of reading only the first digits', () => {
    expect(parseBpm(' 134 ')).toBe(134);
    expect(parseBpm('13 4')).toBe(134);
    expect(parseBpm('   ')).toBeNull();
  });

  it('rejects text with junk after the number rather than guessing', () => {
    expect(parseBpm('12abc')).toBeNull();
    expect(parseBpm('1e2x')).toBeNull();
  });
});
