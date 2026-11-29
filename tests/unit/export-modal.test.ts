import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const SAMPLE_RATE = 48000;
const WAV_HEADER_BYTES = 44;

/** Audio is "started" only when a test says so; nothing here opens a real AudioContext. */
const engine = vi.hoisted(() => {
  const state = { audio: false };
  const context = { sampleRate: 48000 };
  const bus = { output: { id: 'master-out' } };
  return {
    state,
    context,
    bus,
    previewPreset: vi.fn(() => Promise.resolve()),
    stopPreview: vi.fn(),
    isPlaying: vi.fn(() => state.audio),
    getMasterBus: vi.fn(() => (state.audio ? bus : null)),
    getAudioContext: vi.fn(() => (state.audio ? context : null)),
    syncDocument: vi.fn(),
    queueStage: vi.fn(),
    start: vi.fn(() => Promise.resolve()),
    stop: vi.fn(),
    setPlayMode: vi.fn(),
    subscribeVisualFrame: vi.fn(() => () => undefined),
    subscribeError: vi.fn(() => () => undefined),
  };
});
vi.mock('../../src/audio/live-engine', () => ({ liveEngine: engine, preloadAudioModules: vi.fn() }));

/** A recorder stand-in that hands back two seconds of stereo 16-bit audio. */
const recorder = vi.hoisted(() => {
  const state = { recording: false, bytes: 44 + 2 * 48000 * 4 };
  return {
    state,
    start: vi.fn(() => {
      state.recording = true;
    }),
    stop: vi.fn(() => {
      if (!state.recording) return null;
      state.recording = false;
      return new Blob([new Uint8Array(state.bytes)], { type: 'audio/wav' });
    }),
  };
});
vi.mock('../../src/audio/live-recorder', () => ({
  createLiveWavRecorder: () => ({
    start: recorder.start,
    stop: recorder.stop,
    isRecording: () => recorder.state.recording,
  }),
}));

import { ExportModal } from '../../src/components/ExportModal';
import { resetRecordingForTests } from '../../src/components/export/recording-store';
import { EXPORT_LABELS } from '../../src/components/ui-labels';
import { publishFrame } from '../../src/components/visual-bus';
import { compileFullSongPatternCode } from '../../src/compiler/strudel-compiler';
import type { AbletonExporter, AbletonExportOptions, AbletonExportResult } from '../../src/export/types';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';
import { usePatchStore } from '../../src/store/usePatchStore';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const store = () => usePatchStore.getState();

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function mount(element: ReactElement): void {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(element));
}

function q<T extends Element = HTMLElement>(selector: string): T {
  const found = container?.querySelector<T>(selector) ?? null;
  if (!found) throw new Error(`nothing matches ${selector}`);
  return found;
}

function has(selector: string): boolean {
  return (container?.querySelector(selector) ?? null) !== null;
}

function text(): string {
  return container?.textContent ?? '';
}

function click(element: Element): void {
  act(() => {
    (element as HTMLElement).click();
  });
}

async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function setPlaying(playing: boolean): void {
  engine.state.audio = playing;
  act(() =>
    publishFrame({
      playing,
      currentStageId: 'main',
      pendingStageId: null,
      barInStage: 0,
      stageBars: 16,
      beatInBar: 0,
      step16: 0,
      stageProgress01: 0,
      activeVoicePulses: {},
      masterLevels: { peakL: 0, peakR: 0, waveform: new Float32Array(0) },
    }),
  );
}

/** An exporter the test drives by hand: report progress, then finish, fail or wait for cancel. */
function controlledExporter() {
  let resolve: (result: AbletonExportResult) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const calls: AbletonExportOptions[] = [];
  const exporter = vi.fn<AbletonExporter>((_doc, options) => {
    calls.push(options);
    return new Promise<AbletonExportResult>((res, rej) => {
      resolve = res;
      reject = rej;
    });
  });
  return {
    exporter,
    calls,
    finish: (result: AbletonExportResult) => resolve(result),
    fail: (error: unknown) => reject(error),
  };
}

let createObjectURL: ReturnType<typeof vi.fn>;
let anchorClick: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  usePatchStore.setState({
    doc: STARTER_RIGS[0].build(),
    past: [],
    future: [],
    selectedNodeId: null,
    hoveredNodeId: null,
    toast: null,
  });
  createObjectURL = vi.fn(() => 'blob:download');
  Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
  anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  recorder.start.mockClear();
  recorder.stop.mockClear();
  recorder.state.recording = false;
  resetRecordingForTests();
  setPlaying(false);
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  container?.remove();
  container = null;
  anchorClick.mockRestore();
});

describe('Ableton export section', () => {
  it('without an exporter the button is honest and disabled', () => {
    mount(createElement(ExportModal, { onClose: () => undefined }));
    const button = q<HTMLButtonElement>('[data-action="export-zip"]');
    expect(button.disabled).toBe(true);
    expect(button.textContent).toBe(EXPORT_LABELS.notYet);
    expect(text()).toContain(EXPORT_LABELS.abletonHead);
    expect(has('[role="progressbar"]')).toBe(false);
  });

  it('both options start on and are passed to the exporter with progress shown', async () => {
    const run = controlledExporter();
    mount(createElement(ExportModal, { onClose: () => undefined, exporter: run.exporter }));
    const bake = q<HTMLInputElement>('input[name="bakeSidechain"]');
    const master = q<HTMLInputElement>('input[name="includeMasterMix"]');
    expect(bake.checked).toBe(true);
    expect(master.checked).toBe(true);
    expect(bake.closest('label')?.textContent).toContain(EXPORT_LABELS.bakeSidechain);
    expect(master.closest('label')?.textContent).toContain(EXPORT_LABELS.includeMaster);

    click(q('[data-action="export-zip"]'));
    expect(run.exporter).toHaveBeenCalledTimes(1);
    expect(run.exporter.mock.calls[0][0]).toBe(store().doc);
    expect(run.calls[0].bakeSidechain).toBe(true);
    expect(run.calls[0].includeMasterMix).toBe(true);
    expect(run.calls[0].signal?.aborted).toBe(false);

    act(() => run.calls[0].onProgress?.({ step: 'render', ratio: 0.5 }));
    const bar = q('[role="progressbar"]');
    expect(bar.getAttribute('aria-valuenow')).toBe('50');
    expect(text()).toContain(EXPORT_LABELS.steps.render);
    expect(q<HTMLButtonElement>('[data-action="export-zip"]').disabled).toBe(true);
    expect(q<HTMLInputElement>('input[name="bakeSidechain"]').disabled).toBe(true);

    run.finish({ filename: 'Berlin_Warehouse.zip', blob: new Blob(['zip']) });
    await settle();
  });

  it('unticked options reach the exporter as off', () => {
    const run = controlledExporter();
    mount(createElement(ExportModal, { onClose: () => undefined, exporter: run.exporter }));
    click(q('input[name="bakeSidechain"]'));
    click(q('input[name="includeMasterMix"]'));
    click(q('[data-action="export-zip"]'));
    expect(run.calls[0].bakeSidechain).toBe(false);
    expect(run.calls[0].includeMasterMix).toBe(false);
  });

  it('Cancel aborts the export and resets the section; a late result is ignored', async () => {
    const run = controlledExporter();
    mount(createElement(ExportModal, { onClose: () => undefined, exporter: run.exporter }));
    click(q('[data-action="export-zip"]'));
    act(() => run.calls[0].onProgress?.({ step: 'midi', ratio: 0.7 }));
    click(q('[data-action="cancel-export"]'));

    expect(run.calls[0].signal?.aborted).toBe(true);
    expect(has('[role="progressbar"]')).toBe(false);
    expect(has('[data-action="cancel-export"]')).toBe(false);
    expect(q<HTMLButtonElement>('[data-action="export-zip"]').disabled).toBe(false);
    expect(text()).toContain(EXPORT_LABELS.cancelled);

    run.finish({ filename: 'late.zip', blob: new Blob(['late']) });
    await settle();
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it('a finished export downloads the zip', async () => {
    const run = controlledExporter();
    mount(createElement(ExportModal, { onClose: () => undefined, exporter: run.exporter }));
    click(q('[data-action="export-zip"]'));
    const blob = new Blob(['zip-bytes'], { type: 'application/zip' });
    run.finish({ filename: 'Berlin_Warehouse_134bpm.zip', blob });
    await settle();

    expect(createObjectURL).toHaveBeenCalledWith(blob);
    const anchor = anchorClick.mock.contexts[0] as HTMLAnchorElement;
    expect(anchor.download).toBe('Berlin_Warehouse_134bpm.zip');
    expect(text()).toContain(EXPORT_LABELS.done('Berlin_Warehouse_134bpm.zip'));
    expect(has('[role="progressbar"]')).toBe(false);
  });

  it('a failed export says so in plain words and can be tried again', async () => {
    const run = controlledExporter();
    mount(createElement(ExportModal, { onClose: () => undefined, exporter: run.exporter }));
    click(q('[data-action="export-zip"]'));
    run.fail(new Error('Disk full'));
    await settle();

    const alert = q('.export-error[role="alert"]');
    expect(alert.textContent).toContain(EXPORT_LABELS.failed);
    expect(alert.textContent).toContain('Disk full');
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(q<HTMLButtonElement>('[data-action="export-zip"]').disabled).toBe(false);
  });

  it('closing the dialog mid-export aborts it', () => {
    const run = controlledExporter();
    mount(createElement(ExportModal, { onClose: () => undefined, exporter: run.exporter }));
    click(q('[data-action="export-zip"]'));
    act(() => root?.render(null));
    expect(run.calls[0].signal?.aborted).toBe(true);
  });
});

describe('Copy Strudel Pattern (advanced)', () => {
  it('stays folded away until asked for, then shows the whole song as code', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    mount(createElement(ExportModal, { onClose: () => undefined }));
    const toggle = q('[data-action="pattern-toggle"]');
    expect(toggle.textContent).toContain(EXPORT_LABELS.patternToggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(has('textarea.pattern-field')).toBe(false);

    click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const field = q<HTMLTextAreaElement>('textarea.pattern-field');
    expect(field.readOnly).toBe(true);
    expect(field.value).toBe(compileFullSongPatternCode(store().doc));

    click(q('[data-action="copy-pattern"]'));
    expect(writeText).toHaveBeenCalledWith(field.value);
    await settle();
    expect(text()).toContain(EXPORT_LABELS.patternCopied);
  });
});

describe('live WAV recording', () => {
  it('asks for Play first while no audio is running', () => {
    mount(createElement(ExportModal, { onClose: () => undefined }));
    expect(text()).toContain(EXPORT_LABELS.pressPlay);
    expect(q<HTMLButtonElement>('[data-action="record"]').disabled).toBe(true);
    expect(engine.getAudioContext).not.toHaveBeenCalled();
  });

  it('offers Play right next to Record, so the set can start without leaving the window', () => {
    mount(createElement(ExportModal, { onClose: () => undefined }));
    const play = q<HTMLButtonElement>('[data-action="play-for-record"]');
    expect(play.textContent).toBe(EXPORT_LABELS.playForRecord);
    click(play);
    expect(engine.start).toHaveBeenCalledTimes(1);
  });

  it('hides that Play button once the set plays', () => {
    setPlaying(true);
    mount(createElement(ExportModal, { onClose: () => undefined }));
    expect(has('[data-action="play-for-record"]')).toBe(false);
  });

  it('records the master output, then offers the take as a .wav download', () => {
    setPlaying(true);
    mount(createElement(ExportModal, { onClose: () => undefined }));
    click(q('[data-action="record"]'));
    expect(recorder.start).toHaveBeenCalledWith(engine.context, engine.bus.output);
    expect(text()).toContain(EXPORT_LABELS.recordingNow);
    expect(has('[data-action="record"]')).toBe(false);

    click(q('[data-action="stop-record"]'));
    const seconds = (recorder.state.bytes - WAV_HEADER_BYTES) / (4 * SAMPLE_RATE);
    expect(text()).toContain(EXPORT_LABELS.take('0:02'));
    expect(seconds).toBe(2);

    click(q('[data-action="download-wav"]'));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const anchor = anchorClick.mock.contexts[0] as HTMLAnchorElement;
    expect(anchor.download).toMatch(/\.wav$/);
  });

  it('an empty take says nothing was captured', () => {
    setPlaying(true);
    recorder.state.bytes = WAV_HEADER_BYTES;
    mount(createElement(ExportModal, { onClose: () => undefined }));
    click(q('[data-action="record"]'));
    click(q('[data-action="stop-record"]'));
    expect(text()).toContain(EXPORT_LABELS.emptyTake);
    expect(has('[data-action="download-wav"]')).toBe(false);
    recorder.state.bytes = WAV_HEADER_BYTES + 2 * SAMPLE_RATE * 4;
  });

  it('a take survives closing the dialog, and stopping playback finalizes it', () => {
    setPlaying(true);
    mount(createElement(ExportModal, { onClose: () => undefined }));
    click(q('[data-action="record"]'));
    act(() => root?.render(null));
    expect(recorder.state.recording).toBe(true);
    setPlaying(false);
    expect(recorder.state.recording).toBe(false);
    act(() => root?.render(createElement(ExportModal, { onClose: () => undefined })));
    expect(has('[data-action="download-wav"]')).toBe(true);
    expect(text()).toContain(EXPORT_LABELS.take('0:02'));
  });
});

describe('export dialog keyboard access', () => {
  it('owns focus, traps Tab in both directions, closes with Escape and restores focus', () => {
    const trigger = document.createElement('button');
    document.body.appendChild(trigger);
    trigger.focus();
    const close = vi.fn();
    mount(createElement(ExportModal, { onClose: close }));
    const first = q<HTMLButtonElement>('.modal-close');
    const last = q<HTMLButtonElement>('[data-action="pattern-toggle"]');
    expect(document.activeElement).toBe(first);
    act(() => first.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true })));
    expect(document.activeElement).toBe(last);
    act(() => last.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })));
    expect(document.activeElement).toBe(first);
    act(() => first.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    expect(close).toHaveBeenCalledTimes(1);
    act(() => root?.render(null));
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });
});
