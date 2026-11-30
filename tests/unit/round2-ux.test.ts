import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** No real audio in unit tests: the parts and the paused check only ask the engine a few things. */
const engine = vi.hoisted(() => ({
  isPlaying: vi.fn(() => false),
  queueStage: vi.fn(),
  getAudioContext: vi.fn(() => null),
  subscribeContextState: vi.fn(() => () => undefined),
  subscribeVisualFrame: vi.fn(() => () => undefined),
  subscribeError: vi.fn(() => () => undefined),
  syncDocument: vi.fn(),
  previewPreset: vi.fn(() => Promise.resolve()),
  stopPreview: vi.fn(),
  getMasterBus: vi.fn(() => null),
  start: vi.fn(() => Promise.resolve()),
  stop: vi.fn(),
  setPlayMode: vi.fn(),
}));
vi.mock('../../src/audio/live-engine', () => ({ liveEngine: engine, preloadAudioModules: vi.fn() }));

import { audioPausedWhilePlaying } from '../../src/components/audio-paused';
import { resolveDrawerStageId } from '../../src/components/drawer/focus-stage';
import { insertExistingFx, masterCableGeometries } from '../../src/components/graph/canvas-hooks';
import { isMasterCableId, masterCableId, masterCableSource, masterCables } from '../../src/components/graph/master-cables';
import { applyDropPlan, planPresetDrop } from '../../src/components/graph/preset-drop';
import { ROLE_COLORS, roleKeyForRole, roleKeyForSound, roleStyle } from '../../src/components/role-colors';
import { resolveStudioKey } from '../../src/components/shortcuts/studio-keys';
import { launchPartNumber } from '../../src/components/tracks/launch-part';
import { renamedLabel } from '../../src/components/tracks/PartNameInput';
import {
  LEVEL_DEFAULT_DB,
  LEVEL_MAX_DB,
  LEVEL_MIN_DB,
  clampLevelDb,
  formatLevelDb,
  meterFraction,
  readLevelDb,
  readMeterPeak,
  writeLevelDb,
} from '../../src/components/tracks/track-level';
import type { LiveVisualFrame } from '../../src/audio/live-engine';
import type { PatchDocument, SoundNode, StudioNode } from '../../src/model/schema';
import { SOUND_PRESETS } from '../../src/presets/sound-presets';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';
import { usePickedStage } from '../../src/store/picked-stage';
import { usePatchStore } from '../../src/store/usePatchStore';

const store = () => usePatchStore.getState();
const doc = () => store().doc;
const rig = (): PatchDocument => STARTER_RIGS[0].build();
const NO_SIZES = new Map();
const FX_PRESET_ID = SOUND_PRESETS.find((preset) => preset.kind === 'fx')?.id ?? '';

function resetStore(next: PatchDocument = rig()): void {
  usePatchStore.setState({ doc: next, past: [], future: [], selectedNodeId: null, selectedNodeIds: [], hoveredNodeId: null, toast: null });
}

function node(id: string): StudioNode | undefined {
  return doc().nodes.find((n) => n.id === id);
}

function edgePairs(d: PatchDocument): string[] {
  return d.edges.map((edge) => `${edge.source}>${edge.target}`).sort();
}

/* ---------- colour maths for the contrast checks (WCAG 2) ---------- */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
function hue(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d === 0) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}
const BG = '#0a0a0b';
const SURFACE = '#121215';
const ACCENT = '#ffd21f';

function key(init: Partial<KeyboardEvent> & { key: string }): Parameters<typeof resolveStudioKey>[0] {
  return { code: '', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, repeat: false, ...init };
}
function element(html: string, selector: string): Element {
  const host = document.createElement('div');
  host.innerHTML = html;
  document.body.append(host);
  const found = host.querySelector(selector);
  if (!found) throw new Error(`missing ${selector}`);
  return found;
}

beforeEach(() => {
  resetStore();
  usePickedStage.getState().clearPickedStage();
});
afterEach(() => {
  document.body.innerHTML = '';
});

describe('role colours', () => {
  it('keeps every role readable on the dark screen', () => {
    for (const [role, color] of Object.entries(ROLE_COLORS)) {
      expect(contrast(color.dot, SURFACE), `${role} dot`).toBeGreaterThanOrEqual(4.5);
      // A lit cell is a quiet tint; its 3px role-colour edge is what separates it from the grid.
      expect(contrast(color.dot, color.fill), `${role} edge on lit cell`).toBeGreaterThanOrEqual(3);
      expect(contrast('#f2f2ee', color.fill), `${role} name on lit cell`).toBeGreaterThanOrEqual(7);
      expect(contrast('#f2f2ee', color.fillPlaying), `${role} name on playing cell`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(color.ink, BG), `${role} chip text`).toBeGreaterThanOrEqual(7);
    }
  });

  it('never borrows the yellow reserved for play, focus and selection', () => {
    for (const [role, color] of Object.entries(ROLE_COLORS)) {
      const distance = Math.abs(hue(color.dot) - hue(ACCENT));
      expect(Math.min(distance, 360 - distance), role).toBeGreaterThanOrEqual(10);
    }
  });

  it('maps sounds and rows to one role each', () => {
    expect(roleKeyForRole('pulse')).toBe('kick');
    expect(roleKeyForRole('top')).toBe('hats');
    expect(roleKeyForRole('fx')).toBe('fx');
    expect(roleKeyForRole('nonsense')).toBe('fx');
    expect(roleKeyForSound('darkPad', 'space', { mode: 'warehouseStab' })).toBe('stab');
    expect(roleKeyForSound('darkPad', 'space', {})).toBe('pad');
    expect(roleKeyForSound('acid303', 'bass', null)).toBe('acid');
    expect(roleKeyForSound('subBass', 'bass', null)).toBe('bass');
    expect(roleStyle('kick')).toMatchObject({ '--role': ROLE_COLORS.kick.dot, '--role-fill': ROLE_COLORS.kick.fill });
  });
});

describe('cables into master', () => {
  it('runs from each sound with no FX and each wired FX at the end of a chain', () => {
    const cables = masterCables(rig());
    const sources = cables.map((cable) => cable.source).sort();
    expect(sources).toEqual([
      'bass-main',
      'fx-acid-muffle',
      'fx-delay',
      'fx-hall',
      'fx-riser',
      'fx-rumble',
      'fx-stab-echo',
      'hat-main',
      'perc-main',
      'roll-main',
    ]);
    expect(cables.every((cable) => cable.target === 'master' && isMasterCableId(cable.id))).toBe(true);
    expect(masterCableSource(masterCableId('hat-main'))).toBe('hat-main');
    expect(masterCableSource('e-1')).toBeNull();
  });

  it('is never part of the saved set and skips a free FX card', () => {
    const d = rig();
    const withFree = { ...d, nodes: [...d.nodes, { ...(d.nodes.find((n) => n.kind === 'fx') as StudioNode), id: 'fx-free' }] };
    expect(masterCables(withFree).some((cable) => cable.source === 'fx-free')).toBe(false);
    expect(d.edges.some((edge) => isMasterCableId(edge.id))).toBe(false);
    expect(masterCables({ ...d, nodes: d.nodes.filter((n) => n.kind !== 'master') })).toEqual([]);
  });

  it('turns an FX dropped on one into an FX after that sound, as one undo step', () => {
    const geometry = masterCableGeometries(doc(), NO_SIZES).find((g) => g.id === masterCableId('roll-main'));
    if (!geometry) throw new Error('no cable from roll-main');
    const point = { x: (geometry.source.x + geometry.target.x) / 2, y: (geometry.source.y + geometry.target.y) / 2 };
    const plan = planPresetDrop(doc(), NO_SIZES, FX_PRESET_ID, point, 'main');
    expect(plan).toEqual({ kind: 'attach', presetId: FX_PRESET_ID, afterId: 'roll-main' });
    const before = edgePairs(doc());
    const [fxId] = applyDropPlan(plan!);
    expect(fxId).toBeTruthy();
    expect(edgePairs(doc())).toContain(`roll-main>${fxId}`);
    expect(edgePairs(doc())).toContain(`${fxId}>build`);
    expect(store().past).toHaveLength(1);
    store().undo();
    expect(edgePairs(doc())).toEqual(before);
  });

  it('wires a free FX card dragged onto one, as one undo step', () => {
    const fxId = store().addFxFromPreset(FX_PRESET_ID);
    if (!fxId) throw new Error('no fx');
    const pastBefore = store().past.length;
    const before = edgePairs(doc());
    expect(insertExistingFx(masterCableId('bass-main'), fxId)).toBe(true);
    expect(edgePairs(doc())).toEqual(expect.arrayContaining([`bass-main>${fxId}`, `${fxId}>main`]));
    expect(store().past.length).toBe(pastBefore + 1);
    store().undo();
    expect(edgePairs(doc())).toEqual(before);
  });
});

describe('studio keys', () => {
  it('maps digits, arrows and letters', () => {
    expect(resolveStudioKey(key({ key: '3', code: 'Digit3' }), document.body)).toEqual({ kind: 'part', number: 3 });
    expect(resolveStudioKey(key({ key: 'End', code: 'Numpad1' }), document.body)).toEqual({ kind: 'part', number: 1 });
    expect(resolveStudioKey(key({ key: 'ArrowRight' }), document.body)).toEqual({ kind: 'step', step: 1 });
    expect(resolveStudioKey(key({ key: 'ArrowLeft' }), document.body)).toEqual({ kind: 'step', step: -1 });
    expect(resolveStudioKey(key({ key: 'M' }), document.body)).toEqual({ kind: 'mute' });
    expect(resolveStudioKey(key({ key: 's' }), document.body)).toEqual({ kind: 'solo' });
    expect(resolveStudioKey(key({ key: 'v' }), document.body)).toEqual({ kind: 'view' });
    expect(resolveStudioKey(key({ key: '?', shiftKey: true }), document.body)).toEqual({ kind: 'help' });
    expect(resolveStudioKey(key({ key: '0', code: 'Digit0' }), document.body)).toBeNull();
  });

  it('ignores keys while typing in a box', () => {
    for (const html of ['<input />', '<textarea></textarea>', '<select><option>a</option></select>', '<div contenteditable="true"><b>x</b></div>']) {
      const target = element(html, 'input, textarea, select, b');
      expect(resolveStudioKey(key({ key: '1', code: 'Digit1' }), target), html).toBeNull();
      expect(resolveStudioKey(key({ key: 'v' }), target), html).toBeNull();
      expect(resolveStudioKey(key({ key: '?', shiftKey: true }), target), html).toBeNull();
    }
  });

  it('ignores chords, held keys and arrows that belong to a control', () => {
    expect(resolveStudioKey(key({ key: 'v', ctrlKey: true }), document.body)).toBeNull();
    expect(resolveStudioKey(key({ key: 's', metaKey: true }), document.body)).toBeNull();
    expect(resolveStudioKey(key({ key: '2', code: 'Digit2', altKey: true }), document.body)).toBeNull();
    expect(resolveStudioKey(key({ key: 'm', repeat: true }), document.body)).toBeNull();
    expect(resolveStudioKey(key({ key: '!', code: 'Digit1', shiftKey: true }), document.body)).toBeNull();
    const slider = element('<div role="slider" tabindex="0"></div>', '[role="slider"]');
    expect(resolveStudioKey(key({ key: 'ArrowRight' }), slider)).toBeNull();
    const card = element('<div class="react-flow__node"><span>card</span></div>', 'span');
    expect(resolveStudioKey(key({ key: 'ArrowLeft' }), card)).toBeNull();
  });

  it('launches part N in song order', () => {
    expect(launchPartNumber(2)).toBe(true);
    expect(doc().transport.activeStageId).toBe(doc().stageOrder[1]);
    expect(usePickedStage.getState().pickedStageId).toBe(doc().stageOrder[1]);
    expect(launchPartNumber(9)).toBe(false);
  });
});

describe('part rename and duplicate', () => {
  it('saves a trimmed new name only when it changed', () => {
    expect(renamedLabel('  DROP  ', 'MAIN')).toBe('DROP');
    expect(renamedLabel('MAIN', 'MAIN')).toBeNull();
    expect(renamedLabel('   ', 'MAIN')).toBeNull();
    expect(renamedLabel('X'.repeat(40), 'MAIN')).toHaveLength(24);
  });

  it('renames a part as one undo step', () => {
    store().updateNodeLabel('main', 'DROP');
    expect(node('main')?.label).toBe('DROP');
    expect(store().past).toHaveLength(1);
    store().undo();
    expect(node('main')?.label).toBe('MAIN');
  });

  it('copies a part right after the original with all its sounds, as one undo step', () => {
    const before = doc();
    const copyId = store().duplicateStage('main');
    if (!copyId) throw new Error('no copy');
    const order = doc().stageOrder;
    expect(order[order.indexOf('main') + 1]).toBe(copyId);
    const into = (d: PatchDocument, id: string) => d.edges.filter((e) => e.target === id).map((e) => e.source).sort();
    expect(into(doc(), copyId)).toEqual(into(before, 'main'));
    // The song already has a MAIN 2, so the copy takes the next free number.
    expect(node(copyId)?.label).toBe('MAIN 3');
    expect(store().past).toHaveLength(1);
    store().undo();
    expect(doc().stageOrder).toEqual(before.stageOrder);
    expect(node(copyId)).toBeUndefined();
  });
});

describe('drawer target lock', () => {
  const d = rig();
  it('stays on the part the user picked, even while another part plays', () => {
    expect(resolveDrawerStageId(d, 'break', true, 'main')).toBe('break');
    expect(resolveDrawerStageId(d, 'break', false, null)).toBe('break');
  });
  it('follows the music only with no pick, or when the picked part is gone', () => {
    expect(resolveDrawerStageId(d, null, true, 'build')).toBe('build');
    expect(resolveDrawerStageId(d, 'deleted-part', true, 'build')).toBe('build');
    expect(resolveDrawerStageId(d, null, false, 'build')).toBe(d.transport.activeStageId);
  });
});

describe('track level adapter', () => {
  const sound = (): SoundNode => rig().nodes.find((n) => n.id === 'bass-main') as SoundNode;
  it('reads 0 dB when the sound has no level yet', () => {
    const { level: _unused, ...plain } = sound();
    expect(readLevelDb(plain as StudioNode)).toBe(LEVEL_DEFAULT_DB);
    expect(readLevelDb(undefined)).toBe(0);
    expect(readLevelDb(rig().nodes.find((n) => n.kind === 'fx'))).toBe(0);
  });
  it('reads the sound level, clamped to the fader range', () => {
    const base = sound();
    const withLevel = (level: unknown) => ({ ...base, level }) as unknown as StudioNode;
    expect(readLevelDb(withLevel(-6))).toBe(-6);
    expect(readLevelDb(withLevel(99))).toBe(LEVEL_MAX_DB);
    expect(readLevelDb(withLevel(-99))).toBe(LEVEL_MIN_DB);
    expect(readLevelDb(withLevel('loud'))).toBe(0);
    expect(clampLevelDb(Number.NaN)).toBe(0);
    expect(clampLevelDb(-3.3)).toBe(-3.5);
  });
  it('writes the level through setSoundLevel, one undo step per drag', () => {
    writeLevelDb('bass-main', -4, false);
    writeLevelDb('bass-main', -8, true);
    expect(readLevelDb(node('bass-main'))).toBe(-8);
    expect(store().past).toHaveLength(1);
  });
  it('shows a dB readout', () => {
    expect(formatLevelDb(2.5)).toBe('+2.5 dB');
    expect(formatLevelDb(0)).toBe('0.0 dB');
    expect(formatLevelDb(-6)).toBe('-6.0 dB');
  });
  it('keeps the meter still when the frame has no level for the sound', () => {
    const frame = { activeVoicePulses: [] } as unknown as LiveVisualFrame;
    expect(readMeterPeak(null, 'bass-main')).toBeNull();
    expect(readMeterPeak(frame, 'bass-main')).toBeNull();
    const withLevels = { ...frame, levels: { 'bass-main': 0.5 } } as unknown as LiveVisualFrame;
    expect(readMeterPeak(withLevels, 'bass-main')).toBe(0.5);
    expect(meterFraction(0)).toBe(0);
    expect(meterFraction(1)).toBe(1);
  });
});

describe('truthful transport', () => {
  it('says paused only while the set is meant to play and the browser holds the sound', () => {
    expect(audioPausedWhilePlaying(true, 'suspended')).toBe(true);
    expect(audioPausedWhilePlaying(true, 'interrupted')).toBe(true);
    expect(audioPausedWhilePlaying(true, 'running')).toBe(false);
    expect(audioPausedWhilePlaying(false, 'suspended')).toBe(false);
  });
});
