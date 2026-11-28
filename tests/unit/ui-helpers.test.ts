import { describe, it, expect } from 'vitest';
import { isEditableTarget, isSpaceKey, resolveShortcut, type ShortcutKeyEvent } from '../../src/components/keyboard';
import { getCableVisualState, CABLE_ACCENT } from '../../src/components/edges/SignalCableEdge';
import { COMPACT_KNOB_LABELS } from '../../src/components/nodes/knob-defs';
import { waveformBarHeights } from '../../src/components/nodes/MasterNodeCard';
import { BPM_MAX, BPM_MIN, parseBpm } from '../../src/components/transport-controls';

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

describe('cable look', () => {
  it('active cables are yellow and pulse; dimmed ones never pulse', () => {
    const active = getCableVisualState({ belongsToActiveStage: true, hovered: false });
    expect(active.stroke).toBe(CABLE_ACCENT);
    expect(active.pulse).toBe(true);
    expect(getCableVisualState({ belongsToActiveStage: false, hovered: false }).pulse).toBe(false);
  });

  it('a cable an FX card is about to splice into is fully lit', () => {
    expect(getCableVisualState({ belongsToActiveStage: false, hovered: false, spliceTarget: true }).opacity).toBe(1);
  });

  it('a selected cable stays visible even when it is not active', () => {
    const selected = getCableVisualState({ belongsToActiveStage: false, hovered: false, selected: true });
    expect(selected.opacity).toBeGreaterThan(0.9);
    expect(selected.stroke).not.toBe(CABLE_ACCENT);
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

  it('uses the design range of 110-155 BPM', () => {
    expect(BPM_MIN).toBe(110);
    expect(BPM_MAX).toBe(155);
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
