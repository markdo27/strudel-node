import { afterEach, describe, expect, it, vi } from 'vitest';
import * as strudelCore from '@strudel/core';
import * as strudelMini from '@strudel/mini';
import * as strudelTonal from '@strudel/tonal';
import { transpiler } from '@strudel/transpiler';
import { compileStageForLive } from '../../src/compiler/strudel-compiler';
import type {
  DriveChopFxNode,
  FilterRiserFxNode,
  MasterNode,
  PatchDocument,
  StageNode,
} from '../../src/model/schema';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';
import { createStageSequencer } from '../../src/audio/stage-sequencer';
import { createLiveWavRecorder, encodeStereoWav } from '../../src/audio/live-recorder';
import {
  createLiveStudioEngine,
  createQuantizedTransitionPattern,
} from '../../src/audio/live-engine';
import { loadStrudelBundle, preloadAudioModules, type StrudelBundle } from '../../src/audio/audio-boot';
import { acquireOfflineSession, isOfflineSessionBusy, OFFLINE_AUDIO_BUSY_MESSAGE } from '../../src/audio/audio-session';
import * as fxGraphModule from '../../src/audio/fx-graph';

function getBerlinDoc(): PatchDocument {
  const rig = STARTER_RIGS.find((r) => r.id === 'berlin-warehouse');
  if (!rig) throw new Error('Missing berlin-warehouse rig');
  return rig.build();
}

function getRigDoc(id: string): PatchDocument {
  const rig = STARTER_RIGS.find((r) => r.id === id);
  if (!rig) throw new Error(`Missing rig ${id}`);
  return rig.build();
}

function readFourCC(view: DataView, offset: number): string {
  return String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3),
  );
}

function readBlobAsArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') {
    return blob.arrayBuffer();
  }
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read Blob'));
    reader.readAsArrayBuffer(blob);
  });
}

// Minimal WebAudio environment mock for end-to-end LiveStudioEngine tests in jsdom
interface RecordedParamEvent {
  method: string;
  value?: number;
  time: number;
}

class MockParam {
  value: number;
  readonly events: RecordedParamEvent[] = [];

  constructor(initial = 0) {
    this.value = initial;
  }

  setValueAtTime(value: number, time: number): this {
    this.value = value;
    this.events.push({ method: 'setValueAtTime', value, time });
    return this;
  }

  linearRampToValueAtTime(value: number, time: number): this {
    this.events.push({ method: 'linearRampToValueAtTime', value, time });
    return this;
  }

  exponentialRampToValueAtTime(value: number, time: number): this {
    this.events.push({ method: 'exponentialRampToValueAtTime', value, time });
    return this;
  }

  setTargetAtTime(value: number, time: number): this {
    this.value = value;
    this.events.push({ method: 'setTargetAtTime', value, time });
    return this;
  }

  setValueCurveAtTime(_values: Float32Array, time: number): this {
    this.events.push({ method: 'setValueCurveAtTime', time });
    return this;
  }

  cancelScheduledValues(time: number): this {
    this.events.push({ method: 'cancelScheduledValues', time });
    return this;
  }
}

class MockNode {
  channelCount = 2;
  channelCountMode = 'max';
  readonly connected = new Set<unknown>();
  onended: (() => void) | null = null;

  connect(target: unknown): unknown {
    this.connected.add(target);
    return target;
  }

  disconnect(target?: unknown): void {
    if (target) {
      this.connected.delete(target);
    } else {
      this.connected.clear();
    }
  }
}

class MockGain extends MockNode {
  readonly gain = new MockParam(1);
}

class MockBiquad extends MockNode {
  type: BiquadFilterType = 'lowpass';
  readonly frequency = new MockParam(350);
  readonly Q = new MockParam(1);
  readonly gain = new MockParam(0);
}

class MockDelay extends MockNode {
  readonly delayTime = new MockParam(0);
}

class MockConvolver extends MockNode {
  buffer: unknown = null;
  normalize = true;
}

class MockWaveShaper extends MockNode {
  curve: Float32Array | null = null;
  oversample: OverSampleType = 'none';
}

class MockCompressor extends MockNode {
  readonly threshold = new MockParam(-24);
  readonly knee = new MockParam(30);
  readonly ratio = new MockParam(12);
  readonly attack = new MockParam(0.003);
  readonly release = new MockParam(0.25);
}

class MockOscillator extends MockNode {
  type: OscillatorType = 'sine';
  readonly frequency = new MockParam(440);
  readonly detune = new MockParam(0);
  start(): void {}
  stop(): void {}
}

class MockBuffer {
  readonly numberOfChannels: number;
  readonly length: number;
  readonly sampleRate: number;
  readonly duration: number;
  private readonly channels: Float32Array[];

  constructor(numberOfChannels: number, length: number, sampleRate: number) {
    this.numberOfChannels = numberOfChannels;
    this.length = length;
    this.sampleRate = sampleRate;
    this.duration = length / sampleRate;
    this.channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }

  getChannelData(ch: number): Float32Array {
    return this.channels[ch] ?? this.channels[0];
  }
}

class MockBufferSource extends MockNode {
  buffer: MockBuffer | null = null;
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  readonly playbackRate = new MockParam(1);
  start(): void {}
  stop(): void {}
}

class MockConstantSource extends MockNode {
  readonly offset = new MockParam(0);
  start(): void {}
  stop(): void {}
}

class MockStereoPanner extends MockNode {
  readonly pan = new MockParam(0);
}

class MockAnalyser extends MockNode {
  fftSize = 256;
  get frequencyBinCount(): number {
    return this.fftSize / 2;
  }
  getFloatTimeDomainData(arr: Float32Array): void {
    arr.fill(0);
  }
}

class MockWorkletNode extends MockNode {
  readonly parameters = new Map<string, MockParam>([
    ['frequency', new MockParam(440)],
    ['q', new MockParam(1)],
    ['drive', new MockParam(0.69)],
    ['value', new MockParam(0.5)],
    ['depth', new MockParam(0)],
  ]);
}

class MockLiveAudioContext {
  currentTime = 0;
  sampleRate = 48000;
  state: AudioContextState = 'suspended';
  readonly destination = new MockNode();
  readonly gains: MockGain[] = [];
  readonly audioWorklet = {
    addModule: vi.fn(async () => undefined),
  };
  resumeCalls = 0;
  closeCalls = 0;

  async resume(): Promise<void> {
    this.resumeCalls += 1;
    this.state = 'running';
  }

  async close(): Promise<void> {
    this.closeCalls += 1;
    this.state = 'closed';
  }

  createGain(): GainNode {
    const g = new MockGain();
    this.gains.push(g);
    return g as unknown as GainNode;
  }

  createBiquadFilter(): BiquadFilterNode {
    return new MockBiquad() as unknown as BiquadFilterNode;
  }

  createDelay(): DelayNode {
    return new MockDelay() as unknown as DelayNode;
  }

  createConvolver(): ConvolverNode {
    return new MockConvolver() as unknown as ConvolverNode;
  }

  createWaveShaper(): WaveShaperNode {
    return new MockWaveShaper() as unknown as WaveShaperNode;
  }

  createDynamicsCompressor(): DynamicsCompressorNode {
    return new MockCompressor() as unknown as DynamicsCompressorNode;
  }

  createOscillator(): OscillatorNode {
    return new MockOscillator() as unknown as OscillatorNode;
  }

  createBufferSource(): AudioBufferSourceNode {
    return new MockBufferSource() as unknown as AudioBufferSourceNode;
  }

  createStereoPanner(): StereoPannerNode {
    return new MockStereoPanner() as unknown as StereoPannerNode;
  }

  createConstantSource(): ConstantSourceNode {
    return new MockConstantSource() as unknown as ConstantSourceNode;
  }

  createAnalyser(): AnalyserNode {
    return new MockAnalyser() as unknown as AnalyserNode;
  }

  createChannelSplitter(): ChannelSplitterNode {
    return new MockNode() as unknown as ChannelSplitterNode;
  }

  createBuffer(channels: number, length: number, sampleRate: number): AudioBuffer {
    return new MockBuffer(channels, length, sampleRate) as unknown as AudioBuffer;
  }

  async decodeAudioData(): Promise<AudioBuffer> {
    return this.createBuffer(2, 256, this.sampleRate);
  }
}

function installWebAudioGlobals(): { contexts: MockLiveAudioContext[]; cleanup: () => void } {
  const contexts: MockLiveAudioContext[] = [];
  const origAudioContext = globalThis.AudioContext;
  const origBaseAudioContext = (globalThis as Record<string, unknown>).BaseAudioContext;
  const origGainNode = globalThis.GainNode;
  const origDynamicsCompressor = globalThis.DynamicsCompressorNode;
  const origWaveShaper = globalThis.WaveShaperNode;
  const origStereoPanner = globalThis.StereoPannerNode;
  const origConstantSource = globalThis.ConstantSourceNode;
  const origAudioWorkletNode = globalThis.AudioWorkletNode;
  const origChannelMerger = globalThis.ChannelMergerNode;
  const origChannelSplitter = globalThis.ChannelSplitterNode;
  const origDelayNode = globalThis.DelayNode;
  const origFetch = globalThis.fetch;

  const stubWavBytes = encodeStereoWav([new Float32Array(64)], [new Float32Array(64)], 48000);

  (globalThis as Record<string, unknown>).BaseAudioContext = MockLiveAudioContext;
  (globalThis as Record<string, unknown>).AudioContext = vi.fn(() => {
    const c = new MockLiveAudioContext();
    contexts.push(c);
    return c;
  });
  (globalThis as Record<string, unknown>).GainNode = function GainNodeCtor() {
    return new MockGain();
  };
  (globalThis as Record<string, unknown>).DynamicsCompressorNode = function CompCtor() {
    return new MockCompressor();
  };
  (globalThis as Record<string, unknown>).WaveShaperNode = function ShaperCtor() {
    return new MockWaveShaper();
  };
  (globalThis as Record<string, unknown>).StereoPannerNode = function PannerCtor() {
    return new MockStereoPanner();
  };
  (globalThis as Record<string, unknown>).ConstantSourceNode = function ConstCtor() {
    return new MockConstantSource();
  };
  (globalThis as Record<string, unknown>).AudioWorkletNode = function WorkletCtor() {
    return new MockWorkletNode();
  };
  (globalThis as Record<string, unknown>).ChannelMergerNode = function MergerCtor() {
    return new MockNode();
  };
  (globalThis as Record<string, unknown>).ChannelSplitterNode = function SplitterCtor() {
    return new MockNode();
  };
  (globalThis as Record<string, unknown>).DelayNode = MockDelay;
  (globalThis as Record<string, unknown>).fetch = vi.fn(async () => ({
    ok: true,
    arrayBuffer: async () => stubWavBytes.slice(0),
    json: async () => ({}),
  }));

  return {
    contexts,
    cleanup: () => {
      globalThis.AudioContext = origAudioContext;
      (globalThis as Record<string, unknown>).BaseAudioContext = origBaseAudioContext;
      globalThis.GainNode = origGainNode;
      globalThis.DynamicsCompressorNode = origDynamicsCompressor;
      globalThis.WaveShaperNode = origWaveShaper;
      globalThis.StereoPannerNode = origStereoPanner;
      globalThis.ConstantSourceNode = origConstantSource;
      globalThis.AudioWorkletNode = origAudioWorkletNode;
      globalThis.ChannelMergerNode = origChannelMerger;
      globalThis.ChannelSplitterNode = origChannelSplitter;
      globalThis.DelayNode = origDelayNode;
      globalThis.fetch = origFetch;
    },
  };
}

describe('StageSequencer', () => {
  it('loops active stage endlessly in LOOP mode and resets stageProgress01 cleanly at bar boundary (0 -> 0.5 -> 0)', () => {
    const doc = getBerlinDoc();
    // main has 16 bars
    const seq = createStageSequencer('main', 'loop');

    const t0 = seq.advanceToCycle(0, doc);
    expect(t0.currentStageId).toBe('main');
    expect(t0.stageEntryCycle).toBe(0);
    expect(t0.stageBar).toBe(0);
    expect(t0.stageBars).toBe(16);
    expect(t0.beatInBar).toBe(0);
    expect(t0.step16).toBe(0);
    expect(t0.stageProgress01).toBeCloseTo(0, 6);
    expect(t0.stageChanged).toBe(false);
    expect(t0.pendingStageId).toBeNull();

    const tMid = seq.advanceToCycle(8, doc);
    expect(tMid.currentStageId).toBe('main');
    expect(tMid.stageEntryCycle).toBe(0);
    expect(tMid.stageBar).toBe(8);
    expect(tMid.stageProgress01).toBeCloseTo(0.5, 6);
    expect(tMid.stageChanged).toBe(false);

    const tWrap = seq.advanceToCycle(16, doc);
    expect(tWrap.currentStageId).toBe('main');
    expect(tWrap.stageEntryCycle).toBe(16);
    expect(tWrap.stageBar).toBe(0);
    expect(tWrap.stageProgress01).toBeCloseTo(0, 6);
    expect(tWrap.stageChanged).toBe(false);

    const tSecondLoopHalf = seq.advanceToCycle(24.5, doc);
    expect(tSecondLoopHalf.currentStageId).toBe('main');
    expect(tSecondLoopHalf.stageEntryCycle).toBe(16);
    expect(tSecondLoopHalf.stageBar).toBe(8);
    expect(tSecondLoopHalf.beatInBar).toBe(2);
    expect(tSecondLoopHalf.step16).toBe(8);
    expect(tSecondLoopHalf.stageProgress01).toBeCloseTo(8.5 / 16, 6);
    expect(tSecondLoopHalf.stageChanged).toBe(false);

    const tThirdWrap = seq.advanceToCycle(32, doc);
    expect(tThirdWrap.currentStageId).toBe('main');
    expect(tThirdWrap.stageEntryCycle).toBe(32);
    expect(tThirdWrap.stageBar).toBe(0);
    expect(tThirdWrap.stageProgress01).toBeCloseTo(0, 6);
  });

  it('handles LOOP -> FLOW handoff from OUTRO and wraps seamlessly back to INTRO (stageOrder[0])', () => {
    const doc = getBerlinDoc();
    // outro has 16 bars and is the last entry of stageOrder
    const seq = createStageSequencer('outro', 'loop');

    const inLoop = seq.advanceToCycle(8, doc);
    expect(inLoop.currentStageId).toBe('outro');
    expect(inLoop.stageProgress01).toBeCloseTo(0.5, 6);

    seq.setPlayMode('flow');
    expect(seq.getState().playMode).toBe('flow');
    expect(seq.getState().currentStageId).toBe('outro');

    const beforeEnd = seq.advanceToCycle(15.75, doc);
    expect(beforeEnd.currentStageId).toBe('outro');
    expect(beforeEnd.stageBar).toBe(15);
    expect(beforeEnd.beatInBar).toBe(3);
    expect(beforeEnd.step16).toBe(12);
    expect(beforeEnd.stageChanged).toBe(false);

    const wrappedToIntro = seq.advanceToCycle(16, doc);
    expect(wrappedToIntro.currentStageId).toBe('intro');
    expect(wrappedToIntro.stageEntryCycle).toBe(16);
    expect(wrappedToIntro.stageBar).toBe(0);
    expect(wrappedToIntro.stageBars).toBe(16);
    expect(wrappedToIntro.stageProgress01).toBeCloseTo(0, 6);
    expect(wrappedToIntro.stageChanged).toBe(true);

    // Continues flowing naturally into build after intro finishes (16 + 16 = 32)
    const flowedToBuild = seq.advanceToCycle(32.01, doc);
    expect(flowedToBuild.currentStageId).toBe('build');
    expect(flowedToBuild.stageEntryCycle).toBe(32);
    expect(flowedToBuild.stageBar).toBe(0);
    expect(flowedToBuild.stageChanged).toBe(true);
  });

  it('queues bar-quantized stage jump in FLOW mode (2.3 -> 3.0), resets stageEntryCycle=3, and continues flowing onward', () => {
    const doc = getBerlinDoc();
    const seq = createStageSequencer('intro', 'flow');

    seq.advanceToCycle(2.3, doc);
    seq.queueStageJump('main', 2.3, 'bar');

    const queued = seq.getState();
    expect(queued.pendingStageId).toBe('main');
    expect(queued.pendingAtCycle).toBe(3);

    const stillIntro = seq.advanceToCycle(2.9, doc);
    expect(stillIntro.currentStageId).toBe('intro');
    expect(stillIntro.pendingStageId).toBe('main');
    expect(stillIntro.stageChanged).toBe(false);

    const landedMain = seq.advanceToCycle(3.0, doc);
    expect(landedMain.currentStageId).toBe('main');
    expect(landedMain.stageEntryCycle).toBe(3);
    expect(landedMain.stageBar).toBe(0);
    expect(landedMain.stageBars).toBe(16);
    expect(landedMain.stageProgress01).toBeCloseTo(0, 6);
    expect(landedMain.pendingStageId).toBeNull();
    expect(landedMain.stageChanged).toBe(true);

    // Midpoint of main (3 + 8 = 11)
    const midMain = seq.advanceToCycle(11, doc);
    expect(midMain.currentStageId).toBe('main');
    expect(midMain.stageBar).toBe(8);
    expect(midMain.stageProgress01).toBeCloseTo(0.5, 6);
    expect(midMain.stageChanged).toBe(false);

    // Finishes main after 16 bars (3 + 16 = 19) and flows to break
    const flowedBreak = seq.advanceToCycle(19, doc);
    expect(flowedBreak.currentStageId).toBe('break');
    expect(flowedBreak.stageEntryCycle).toBe(19);
    expect(flowedBreak.stageBar).toBe(0);
    expect(flowedBreak.stageProgress01).toBeCloseTo(0, 6);
    expect(flowedBreak.stageChanged).toBe(true);

    // Exact integer bar boundary stays on current bar
    seq.queueStageJump('outro', 20.0, 'bar');
    expect(seq.getState().pendingAtCycle).toBe(20);
  });

  it('supports beat quantize (2.1 -> 2.25) and instant quantize (2.1 -> 2.1)', () => {
    const doc = getBerlinDoc();
    const seq = createStageSequencer('intro', 'loop');

    seq.queueStageJump('build', 2.1, 'beat');
    expect(seq.getState().pendingAtCycle).toBeCloseTo(2.25, 6);

    const beforeBeat = seq.advanceToCycle(2.24, doc);
    expect(beforeBeat.currentStageId).toBe('intro');
    expect(beforeBeat.pendingStageId).toBe('build');
    expect(beforeBeat.stageChanged).toBe(false);

    const onBeat = seq.advanceToCycle(2.25, doc);
    expect(onBeat.currentStageId).toBe('build');
    expect(onBeat.stageEntryCycle).toBeCloseTo(2.25, 6);
    expect(onBeat.stageBar).toBe(0);
    expect(onBeat.beatInBar).toBe(1);
    expect(onBeat.step16).toBe(4);
    expect(onBeat.stageProgress01).toBeCloseTo(0, 6);
    expect(onBeat.pendingStageId).toBeNull();
    expect(onBeat.stageChanged).toBe(true);

    seq.queueStageJump('outro', 2.1, 'instant');
    expect(seq.getState().pendingAtCycle).toBeCloseTo(2.1, 6);

    const instantTick = seq.advanceToCycle(2.1, doc);
    expect(instantTick.currentStageId).toBe('outro');
    expect(instantTick.stageEntryCycle).toBeCloseTo(2.1, 6);
    expect(instantTick.stageProgress01).toBeCloseTo(0, 6);
    expect(instantTick.pendingStageId).toBeNull();
    expect(instantTick.stageChanged).toBe(true);
  });

  it('reconciles a deleted active stage mid-playback safely with stageChanged=true and no throw', () => {
    const doc = getBerlinDoc();
    const seq = createStageSequencer('build', 'flow');
    seq.advanceToCycle(3.5, doc);

    const withoutBuild: PatchDocument = {
      ...doc,
      stageOrder: doc.stageOrder.filter((id) => id !== 'build'),
      nodes: doc.nodes.filter((n) => n.id !== 'build'),
      edges: doc.edges.filter((e) => e.source !== 'build' && e.target !== 'build'),
      transport: {
        ...doc.transport,
        activeStageId: 'intro',
      },
    };

    const tick = seq.advanceToCycle(5.25, withoutBuild);
    expect(tick.currentStageId).toBe('intro');
    expect(tick.stageEntryCycle).toBe(5);
    expect(tick.stageChanged).toBe(true);
    expect(Number.isFinite(tick.stageProgress01)).toBe(true);
    expect(tick.stageBar).toBe(0);
    expect(tick.beatInBar).toBe(1);
    expect(tick.step16).toBe(4);
  });

  it('handles live bar-length reduction to 4 while elapsed=6 with zero NaN/Infinity', () => {
    const doc = getBerlinDoc();

    const loopSeq = createStageSequencer('main', 'loop');
    loopSeq.advanceToCycle(6, doc);

    const shrunkDoc: PatchDocument = {
      ...doc,
      nodes: doc.nodes.map((n) =>
        n.kind === 'stage' && n.id === 'main' ? ({ ...n, bars: 4 } satisfies StageNode) : n,
      ),
    };

    const loopTick = loopSeq.advanceToCycle(6, shrunkDoc);
    expect(loopTick.currentStageId).toBe('main');
    expect(loopTick.stageBars).toBe(4);
    expect(loopTick.stageEntryCycle).toBe(4);
    expect(loopTick.stageBar).toBe(2);
    expect(loopTick.stageProgress01).toBeCloseTo(0.5, 6);
    expect(Number.isFinite(loopTick.stageProgress01)).toBe(true);
    expect(Number.isNaN(loopTick.stageBar)).toBe(false);

    const flowSeq = createStageSequencer('main', 'flow');
    flowSeq.advanceToCycle(6, doc);
    const flowTick = flowSeq.advanceToCycle(6, shrunkDoc);
    expect(flowTick.currentStageId).toBe('break');
    expect(flowTick.stageEntryCycle).toBe(4);
    expect(flowTick.stageBar).toBe(2);
    expect(flowTick.stageProgress01).toBeCloseTo(2 / 16, 6);
    expect(flowTick.stageChanged).toBe(true);
    expect(Number.isFinite(flowTick.stageProgress01)).toBe(true);
  });
});

describe('LiveWavRecorder', () => {
  it('encodeStereoWav writes canonical 44-byte RIFF/WAVE 16-bit stereo PCM header and interleaved samples', () => {
    const left = [new Float32Array([0.5, -1.0]), new Float32Array([0.0])];
    const right = [new Float32Array([-0.5, 1.0]), new Float32Array([0.25])];
    const sampleRate = 48000;

    const wavBuffer = encodeStereoWav(left, right, sampleRate);
    // 3 stereo frames * 2 channels * 2 bytes = 12 PCM bytes + 44 header = 56 bytes
    expect(wavBuffer.byteLength).toBe(56);

    const view = new DataView(wavBuffer);
    expect(readFourCC(view, 0)).toBe('RIFF');
    expect(view.getUint32(4, true)).toBe(36 + 12);
    expect(readFourCC(view, 8)).toBe('WAVE');
    expect(readFourCC(view, 12)).toBe('fmt ');
    expect(view.getUint32(16, true)).toBe(16); // PCM subchunk size
    expect(view.getUint16(20, true)).toBe(1); // PCM format
    expect(view.getUint16(22, true)).toBe(2); // stereo channels
    expect(view.getUint32(24, true)).toBe(48000); // sampleRate
    expect(view.getUint32(28, true)).toBe(48000 * 4); // byteRate
    expect(view.getUint16(32, true)).toBe(4); // blockAlign
    expect(view.getUint16(34, true)).toBe(16); // bitsPerSample
    expect(readFourCC(view, 36)).toBe('data');
    expect(view.getUint32(40, true)).toBe(12);

    // Frame 0: L=0.5, R=-0.5
    expect(view.getInt16(44, true)).toBe(Math.round(0.5 * 0x7fff));
    expect(view.getInt16(46, true)).toBe(Math.round(-0.5 * 0x8000));
    // Frame 1: L=-1.0 (-32768), R=1.0 (32767)
    expect(view.getInt16(48, true)).toBe(-32768);
    expect(view.getInt16(50, true)).toBe(32767);
    // Frame 2: L=0, R=0.25
    expect(view.getInt16(52, true)).toBe(0);
    expect(view.getInt16(54, true)).toBe(Math.round(0.25 * 0x7fff));
  });

  it('captures stereo PCM via ScriptProcessorNode without disconnecting source from destination', async () => {
    const recorder = createLiveWavRecorder();
    expect(recorder.isRecording()).toBe(false);
    expect(recorder.stop()).toBeNull();

    const disconnectedTargets: unknown[] = [];
    const connectedTargets: unknown[] = [];
    const destination = { kind: 'destination' } as unknown as AudioDestinationNode;

    const processorMock: {
      onaudioprocess: ((ev: AudioProcessingEvent) => void) | null;
      connect: (t: unknown) => void;
      disconnect: () => void;
    } = {
      onaudioprocess: null,
      connect: (t: unknown) => connectedTargets.push(t),
      disconnect: vi.fn(),
    };

    const gainMock = {
      gain: { value: 1 },
      connect: vi.fn(),
      disconnect: vi.fn(),
    };

    const sourceNode = {
      connect: (t: unknown) => connectedTargets.push(t),
      disconnect: (t?: unknown) => disconnectedTargets.push(t),
    } as unknown as AudioNode;

    const ctxMock = {
      sampleRate: 44100,
      destination,
      createScriptProcessor: vi.fn(() => processorMock),
      createGain: vi.fn(() => gainMock),
    } as unknown as AudioContext;

    recorder.start(ctxMock, sourceNode);
    expect(recorder.isRecording()).toBe(true);
    expect(gainMock.gain.value).toBe(0);
    expect(gainMock.connect).toHaveBeenCalledWith(destination);

    // Simulate audio callback
    const l0 = new Float32Array([0.25, -0.25]);
    const r0 = new Float32Array([-0.25, 0.25]);
    processorMock.onaudioprocess?.({
      inputBuffer: {
        numberOfChannels: 2,
        getChannelData: (ch: number) => (ch === 0 ? l0 : r0),
      },
      outputBuffer: {
        numberOfChannels: 2,
        getChannelData: () => new Float32Array(2),
      },
    } as unknown as AudioProcessingEvent);

    const blob = recorder.stop();
    expect(recorder.isRecording()).toBe(false);
    expect(blob).not.toBeNull();
    expect(blob!.type).toBe('audio/wav');
    expect(blob!.size).toBe(44 + 2 * 4);

    // Must disconnect ONLY the processorNode tap so live master audio stays connected to destination
    expect(disconnectedTargets).toEqual([processorMock]);

    const buf = await readBlobAsArrayBuffer(blob!);
    const view = new DataView(buf);
    expect(readFourCC(view, 0)).toBe('RIFF');
    expect(view.getUint32(24, true)).toBe(44100);
  });
});

describe('LiveStudioEngine', () => {
  let cleanupGlobals: (() => void) | null = null;

  afterEach(() => {
    cleanupGlobals?.();
    cleanupGlobals = null;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('never touches AudioContext before start()/previewPreset() and manages subscriptions and dispose cleanly', () => {
    const engine = createLiveStudioEngine();
    expect(engine.isPlaying()).toBe(false);
    expect(engine.getAudioContext()).toBeNull();
    expect(engine.getMasterBus()).toBeNull();

    const frameCalls: number[] = [];
    const errorCalls: string[] = [];
    const unsubFrame = engine.subscribeVisualFrame((f) => frameCalls.push(f.barInStage));
    const unsubErr = engine.subscribeError((msg) => errorCalls.push(msg));

    const doc = getBerlinDoc();
    expect(() => engine.syncDocument(doc)).not.toThrow();
    expect(engine.getAudioContext()).toBeNull();

    unsubFrame();
    unsubErr();
    expect(() => engine.stop()).not.toThrow();
    expect(() => engine.dispose()).not.toThrow();
  });

  it('rejects Play and Preview while an offline export owns audio, without creating a context', async () => {
    const env = installWebAudioGlobals();
    cleanupGlobals = env.cleanup;
    const engine = createLiveStudioEngine();
    const release = acquireOfflineSession();
    try {
      expect(isOfflineSessionBusy()).toBe(true);
      await expect(engine.start(getBerlinDoc())).rejects.toThrow(OFFLINE_AUDIO_BUSY_MESSAGE);
      await expect(engine.previewPreset('kick-warehouse-909', 132, 'F', 'minor')).rejects.toThrow(OFFLINE_AUDIO_BUSY_MESSAGE);
      expect(env.contexts).toHaveLength(0);
    } finally { release(); release(); engine.dispose(); }
    expect(isOfflineSessionBusy()).toBe(false);
  });

  it('refreshes a live sound Duck edit through the existing graph instead of rebuilding it', async () => {
    vi.useFakeTimers();
    const env = installWebAudioGlobals();
    cleanupGlobals = env.cleanup;
    const originalCreate = fxGraphModule.createFxAudioGraph;
    let graph: fxGraphModule.FxAudioGraph | null = null;
    const factory = vi.spyOn(fxGraphModule, 'createFxAudioGraph').mockImplementation((...args) => {
      graph = originalCreate(...args);
      return graph;
    });
    const engine = createLiveStudioEngine();
    const doc = getBerlinDoc();
    await engine.start(doc);
    const activeGraph = graph as fxGraphModule.FxAudioGraph | null;
    expect(activeGraph).not.toBeNull();
    const update = vi.spyOn(activeGraph!, 'updateSoundParams');
    const sync = vi.spyOn(activeGraph!, 'syncTopology');
    const acid = doc.nodes.find((node) => node.kind === 'sound' && node.soundType === 'acid303');
    if (!acid || acid.kind !== 'sound' || acid.soundType !== 'acid303') throw new Error('missing acid');
    const changed = { ...acid, params: { ...acid.params, duckDepth: 0 } };
    engine.syncDocument({ ...doc, nodes: doc.nodes.map((node) => node.id === acid.id ? changed : node) });
    expect(update).toHaveBeenCalledWith(changed, env.contexts[0].currentTime);
    expect(sync).not.toHaveBeenCalled();
    expect(factory).toHaveBeenCalledTimes(1);
    engine.dispose();
  });

  /** A module loader that stays pending until the test opens the gate. */
  function gatedLoader(): { load: () => Promise<StrudelBundle>; open: () => void; resolved: () => boolean } {
    let open: () => void = () => undefined;
    let done = false;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const load = () =>
      gate.then(async () => {
        const bundle = await loadStrudelBundle();
        done = true;
        return bundle;
      });
    return { load, open: () => open(), resolved: () => done };
  }

  it('creates and resumes the AudioContext inside the Play gesture, before any module import resolves', async () => {
    vi.useFakeTimers();
    const env = installWebAudioGlobals();
    cleanupGlobals = env.cleanup;
    const loader = gatedLoader();
    const engine = createLiveStudioEngine({ loadModules: loader.load });

    expect(env.contexts).toHaveLength(0);
    const started = engine.start(getBerlinDoc());

    // Synchronous part of start(): still inside the click or keypress.
    expect(env.contexts).toHaveLength(1);
    expect(env.contexts[0].resumeCalls).toBe(1);
    expect(loader.resolved()).toBe(false);
    expect(engine.isPlaying()).toBe(false);

    loader.open();
    await started;
    expect(loader.resolved()).toBe(true);
    expect(env.contexts).toHaveLength(1);
    expect(engine.isPlaying()).toBe(true);
    engine.dispose();
  });

  it('stop() while start() is still loading leaves the engine silent once loading finishes', async () => {
    vi.useFakeTimers();
    const env = installWebAudioGlobals();
    cleanupGlobals = env.cleanup;
    const loader = gatedLoader();
    const engine = createLiveStudioEngine({ loadModules: loader.load });

    const started = engine.start(getBerlinDoc());
    engine.stop();
    loader.open();
    await started;

    expect(engine.isPlaying()).toBe(false);
    expect(env.contexts).toHaveLength(1);
    engine.dispose();
  });

  it('previewPreset() also opens the AudioContext before awaiting modules', async () => {
    vi.useFakeTimers();
    const env = installWebAudioGlobals();
    cleanupGlobals = env.cleanup;
    const loader = gatedLoader();
    const engine = createLiveStudioEngine({ loadModules: loader.load });

    const preview = engine.previewPreset('kick-warehouse-909', 132, 'F', 'minor');
    expect(env.contexts).toHaveLength(1);
    expect(env.contexts[0].resumeCalls).toBe(1);
    expect(loader.resolved()).toBe(false);

    loader.open();
    await expect(preview).resolves.toBeUndefined();
    engine.dispose();
  });

  it('preloading the sound modules never creates an AudioContext', async () => {
    const env = installWebAudioGlobals();
    cleanupGlobals = env.cleanup;

    await preloadAudioModules();

    expect(env.contexts).toHaveLength(0);
    expect(globalThis.AudioContext).not.toHaveBeenCalled();
  });

  it('a failed module load is not cached, so the next Play tries again', async () => {
    vi.useFakeTimers();
    const env = installWebAudioGlobals();
    cleanupGlobals = env.cleanup;
    let attempts = 0;
    const engine = createLiveStudioEngine({
      loadModules: async () => {
        attempts += 1;
        if (attempts === 1) throw new Error('network hiccup');
        return loadStrudelBundle();
      },
    });

    await expect(engine.start(getBerlinDoc())).rejects.toThrow('network hiccup');
    expect(engine.isPlaying()).toBe(false);
    await engine.start(getBerlinDoc());
    expect(attempts).toBe(2);
    expect(engine.isPlaying()).toBe(true);
    expect(env.contexts).toHaveLength(1);
    engine.dispose();
  });

  it('runs live playback, sets StageGate explicitly, fires visual pulses & sidechain, schedules live Chop, survives eval errors, and previews presets cleanly', async () => {
    vi.useFakeTimers();
    const env = installWebAudioGlobals();
    cleanupGlobals = env.cleanup;

    const engine = createLiveStudioEngine();
    const frames: Array<{
      playing: boolean;
      currentStageId: string;
      pendingStageId: string | null;
      activeVoicePulses: Record<string, number>;
    }> = [];
    const errors: string[] = [];

    const unsubFrame = engine.subscribeVisualFrame((f) => {
      frames.push({
        playing: f.playing,
        currentStageId: f.currentStageId,
        pendingStageId: f.pendingStageId,
        activeVoicePulses: { ...f.activeVoicePulses },
      });
    });
    const unsubErr = engine.subscribeError((msg) => errors.push(msg));

    const doc = getRigDoc('industrial-90s');
    // Start playback on industrial-90s (has active driveChop fx-drive on main!)
    await engine.start(doc);

    expect(env.contexts).toHaveLength(1);
    const mockCtx = env.contexts[0];
    expect(mockCtx.resumeCalls).toBeGreaterThanOrEqual(1);
    expect(engine.isPlaying()).toBe(true);
    expect(engine.getAudioContext()).toBe(mockCtx as unknown as AudioContext);
    expect(engine.getMasterBus()).not.toBeNull();
    expect(frames.length).toBeGreaterThanOrEqual(1);
    expect(frames[frames.length - 1].playing).toBe(true);
    expect(frames[frames.length - 1].currentStageId).toBe('main');

    // Advance AudioContext clock slightly and tick timers/RAF to let Cyclist emit Kick/Metal/Bass haps + visual pulses
    mockCtx.currentTime = 0.25;
    await vi.advanceTimersByTimeAsync(120);

    const anyKickPulse = frames.some((f) => (f.activeVoicePulses['kick-ind'] ?? 0) > 0);
    expect(anyKickPulse).toBe(true);

    // Sidechain ducking should have scheduled exponential ramps on Bass duckerGain
    const anySidechainDuck = mockCtx.gains.some((g) =>
      g.gain.events.some(
        (e) => e.method === 'exponentialRampToValueAtTime' && e.value !== undefined && e.value < 0.8,
      ),
    );
    expect(anySidechainDuck).toBe(true);

    // Check Drive & Chop node scheduled rhythmic chop gain events
    const driveChopNode = doc.nodes.find(
      (n): n is DriveChopFxNode => n.kind === 'fx' && n.fxType === 'driveChop',
    )!;
    expect(driveChopNode.params.chop).toBe('16th');
    const anyScheduledChopRamps = mockCtx.gains.some((g) =>
      g.gain.events.some((e) => e.method === 'linearRampToValueAtTime' && e.value === 0.03),
    );
    expect(anyScheduledChopRamps).toBe(true);

    // Pure FX param edits update FX immediately without triggering Strudel re-eval
    const fxEvalSpy = vi.spyOn(strudelCore, 'evaluate');
    const fxEditedDoc: PatchDocument = {
      ...doc,
      nodes: doc.nodes.map((n) =>
        n.id === 'fx-hall' && n.kind === 'fx' && n.fxType === 'hallSpace'
          ? { ...n, params: { ...n.params, mix: 0.72 } }
          : n,
      ),
    };
    engine.syncDocument(fxEditedDoc);
    await vi.advanceTimersByTimeAsync(60);
    expect(fxEvalSpy).not.toHaveBeenCalled();

    // Rapid pattern edits coalesce under 40ms debounce into a single Strudel evaluation
    for (let i = 1; i <= 5; i++) {
      engine.syncDocument({
        ...fxEditedDoc,
        meta: { ...fxEditedDoc.meta, swing: 0.02 * i },
      });
    }
    expect(fxEvalSpy).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(50);
    expect(fxEvalSpy).toHaveBeenCalledTimes(1);
    fxEvalSpy.mockRestore();

    // Test immediate FX + Master gain sync + 40ms debounced pattern eval error survival
    const evalSpy = vi.spyOn(strudelCore, 'evaluate').mockRejectedValueOnce(new Error('Simulated Strudel failure'));
    const editedDoc: PatchDocument = {
      ...fxEditedDoc,
      meta: { ...fxEditedDoc.meta, bpm: 140, swing: 0.14 },
      nodes: fxEditedDoc.nodes.map((n) => {
        if (n.kind === 'master') {
          return { ...n, gain: 0.7 } satisfies MasterNode;
        }
        return n;
      }),
    };
    engine.syncDocument(editedDoc);

    await vi.advanceTimersByTimeAsync(60);
    expect(evalSpy).toHaveBeenCalledTimes(1);
    expect(errors).toContain('Simulated Strudel failure');
    expect(engine.isPlaying()).toBe(true);

    evalSpy.mockRestore();

    // Test rig replacement switches active StageGate cleanly to the new rig's activeStageId ('intro' on empty-guided)
    const emptyDoc = getRigDoc('empty-guided');
    engine.syncDocument(emptyDoc);
    await vi.advanceTimersByTimeAsync(20);
    expect(frames[frames.length - 1].currentStageId).toBe('intro');

    // Test stage queuing & playMode switching on Berlin Warehouse
    const berlin = getBerlinDoc();
    // Give build stage a FilterRiser progress check
    const buildRiser = berlin.nodes.find(
      (n): n is FilterRiserFxNode => n.kind === 'fx' && n.fxType === 'filterRiser',
    );
    expect(buildRiser).toBeDefined();
    engine.syncDocument(berlin);
    await vi.advanceTimersByTimeAsync(20);
    engine.setPlayMode('flow');
    engine.queueStage('build');
    expect(frames[frames.length - 1].pendingStageId).toBe('build');

    // Test preset audition does NOT disturb active stage or stop playback
    await expect(engine.previewPreset('acid-303-peak', 136, 'F', 'minor')).resolves.toBeUndefined();
    expect(engine.isPlaying()).toBe(true);
    expect(frames[frames.length - 1].currentStageId).toBe('main');

    // Stop emits clean playing=false frame
    engine.stop();
    expect(engine.isPlaying()).toBe(false);
    expect(frames[frames.length - 1].playing).toBe(false);
    expect(frames[frames.length - 1].activeVoicePulses).toEqual({});

    // Preview while stopped also works cleanly without starting main sequencer
    await expect(engine.previewPreset('kick-warehouse-909', 132, 'F', 'minor')).resolves.toBeUndefined();
    expect(engine.isPlaying()).toBe(false);

    unsubFrame();
    unsubErr();
    engine.dispose();
    expect(mockCtx.closeCalls).toBe(1);
    expect(engine.getAudioContext()).toBeNull();
    expect(engine.getMasterBus()).toBeNull();
  });

  it('switches directly between starter rigs sharing FX node IDs (berlin-warehouse -> acid-peak) immediately without 40ms debounce', async () => {
    vi.useFakeTimers();
    const env = installWebAudioGlobals();
    cleanupGlobals = env.cleanup;

    const engine = createLiveStudioEngine();
    const frames: Array<{
      currentStageId: string;
      barInStage: number;
      activeVoicePulses: Record<string, number>;
    }> = [];
    const unsub = engine.subscribeVisualFrame((f) => {
      frames.push({
        currentStageId: f.currentStageId,
        barInStage: f.barInStage,
        activeVoicePulses: { ...f.activeVoicePulses },
      });
    });

    const berlinBreak = getRigDoc('berlin-warehouse');
    berlinBreak.transport.activeStageId = 'break';
    await engine.start(berlinBreak);
    const mockCtx = env.contexts[0];
    for (let step = 1; step <= 4; step++) {
      mockCtx.currentTime = Number((step * 0.1).toFixed(4));
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(frames[frames.length - 1].currentStageId).toBe('break');

    // acid-peak shares fx-riser & fx-hall with berlin-warehouse but has disjoint sound node IDs
    const acidPeak = getRigDoc('acid-peak');
    const evalSpy = vi.spyOn(strudelCore, 'evaluate');

    engine.syncDocument(acidPeak);
    // Advance only 5ms (< 40ms debounce) so only immediate rig-swap compilation runs
    await vi.advanceTimersByTimeAsync(5);

    expect(frames[frames.length - 1].currentStageId).toBe('main');
    expect(frames[frames.length - 1].barInStage).toBe(0);
    expect(evalSpy).toHaveBeenCalled();
    expect(evalSpy.mock.calls.some(([code]) => code.includes('acid-peak'))).toBe(true);

    for (let step = 5; step <= 12; step++) {
      mockCtx.currentTime = Number((step * 0.1).toFixed(4));
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(frames.some((f) => (f.activeVoicePulses['kick-acid'] ?? 0) > 0)).toBe(true);

    evalSpy.mockRestore();
    unsub();
    engine.dispose();
  });

  it('executes queueStage immediately when stageQuantize is bar at nowCycle=0 and exact bar 4.0', async () => {
    vi.useFakeTimers();
    const env = installWebAudioGlobals();
    cleanupGlobals = env.cleanup;

    const engine = createLiveStudioEngine();
    const frames: Array<{
      currentStageId: string;
      pendingStageId: string | null;
      barInStage: number;
    }> = [];
    const unsub = engine.subscribeVisualFrame((f) => {
      frames.push({
        currentStageId: f.currentStageId,
        pendingStageId: f.pendingStageId,
        barInStage: f.barInStage,
      });
    });

    // 120 BPM => cps = 0.5 => 1 bar = 2.0s, 4 bars = 8.0s
    const doc = getBerlinDoc();
    doc.meta.bpm = 120;
    doc.transport.stageQuantize = 'bar';
    doc.transport.activeStageId = 'main';

    await engine.start(doc);
    const mockCtx = env.contexts[0];
    const evalSpy = vi.spyOn(strudelCore, 'evaluate');

    // Case 1: nowCycle === 0 right after start()
    engine.queueStage('build');
    await vi.advanceTimersByTimeAsync(5);

    expect(frames[frames.length - 1].currentStageId).toBe('build');
    expect(frames[frames.length - 1].pendingStageId).toBeNull();
    expect(evalSpy).toHaveBeenCalledTimes(1);

    // Case 2: advance clock in 100ms ticks to exact bar boundary nowCycle === 4.0
    evalSpy.mockClear();
    for (let step = 1; step <= 80; step++) {
      mockCtx.currentTime = Number((step * 0.1).toFixed(4));
      await vi.advanceTimersByTimeAsync(100);
    }
    // At t = 8.0, lastBegin = 4.075, lastTick = 8.16, clock.duration = 0.05;
    // advancing mockCtx.currentTime to 8.06 yields cyclist.now() === 4.0000000
    mockCtx.currentTime = 8.06;

    engine.queueStage('outro');
    await vi.advanceTimersByTimeAsync(5);

    expect(frames[frames.length - 1].currentStageId).toBe('outro');
    expect(frames[frames.length - 1].pendingStageId).toBeNull();
    expect(evalSpy).toHaveBeenCalledTimes(1);
    // outro has kick-main + hat-main, without the sub bass of the drops
    expect(evalSpy.mock.calls[0][0]).toContain('kick-main');
    expect(evalSpy.mock.calls[0][0]).not.toContain('bass-main');

    evalSpy.mockRestore();
    unsub();
    engine.dispose();
  });

  it('pre-arms FLOW and quantized stage transitions so querying [transitionCycle - 0.1, transitionCycle + 0.25) emits the new stage downbeat at cycle === transitionCycle', async () => {
    strudelMini.miniAllStrings();
    await strudelCore.evalScope(strudelCore, strudelMini, strudelTonal, {
      setcps: () => strudelCore.silence,
      setCps: () => strudelCore.silence,
    });

    const doc = getBerlinDoc();
    const introPlan = compileStageForLive(doc, 'intro', 0);
    const mainPlan = compileStageForLive(doc, 'main', 8);

    const introEval = await strudelCore.evaluate(introPlan.code, transpiler);
    const mainEval = await strudelCore.evaluate(mainPlan.code, transpiler);
    expect(strudelCore.isPattern(introEval.pattern)).toBe(true);
    expect(strudelCore.isPattern(mainEval.pattern)).toBe(true);

    const transitionCycle = 8;
    const transitionPat = createQuantizedTransitionPattern(
      strudelCore.Pattern,
      introEval.pattern as strudelCore.Pattern,
      mainEval.pattern as strudelCore.Pattern,
      transitionCycle,
    );

    const haps = transitionPat
      .queryArc(transitionCycle - 0.1, transitionCycle + 0.25)
      .filter((h) => h.hasOnset());

    const downbeatHaps = haps.filter(
      (h) => Math.abs((h.whole?.begin.valueOf() ?? -1) - transitionCycle) < 1e-6,
    );
    expect(downbeatHaps.length).toBeGreaterThan(0);
    // acid-main is only wired in main (not intro) and must fire right at cycle === 8
    expect(downbeatHaps.some((h) => h.value._nodeId === 'kick-main')).toBe(true);
    expect(downbeatHaps.some((h) => h.value._nodeId === 'acid-main')).toBe(true);

    // End-to-end FLOW pre-arming check inside LiveStudioEngine
    vi.useFakeTimers();
    const env = installWebAudioGlobals();
    cleanupGlobals = env.cleanup;

    const flowDoc: PatchDocument = {
      ...doc,
      meta: { ...doc.meta, bpm: 120 },
      transport: {
        ...doc.transport,
        playMode: 'flow',
        activeStageId: 'intro',
      },
      nodes: doc.nodes.map((n) =>
        n.kind === 'stage' && n.id === 'intro' ? ({ ...n, bars: 4 } satisfies StageNode) : n,
      ),
    };

    const engine = createLiveStudioEngine();
    const frames: Array<{
      currentStageId: string;
      barInStage: number;
      activeVoicePulses: Record<string, number>;
    }> = [];
    const unsub = engine.subscribeVisualFrame((f) => {
      frames.push({
        currentStageId: f.currentStageId,
        barInStage: f.barInStage,
        activeVoicePulses: { ...f.activeVoicePulses },
      });
    });

    await engine.start(flowDoc);
    const mockCtx = env.contexts[0];
    const evalSpy = vi.spyOn(strudelCore, 'evaluate');

    // 120 BPM => 1 bar = 2s, 4 bars = 8s. Advance to t = 7.0s (cycle ~ 3.5, before transitionCycle=4)
    for (let step = 1; step <= 70; step++) {
      mockCtx.currentTime = Number((step * 0.1).toFixed(4));
      await vi.advanceTimersByTimeAsync(100);
    }

    // Build stage should already be pre-evaluated BEFORE crossing cycle 4.0
    expect(frames[frames.length - 1].currentStageId).toBe('intro');
    expect(evalSpy.mock.calls.some(([code]) => code.includes('acid-main') && code.includes('.late(4)'))).toBe(true);

    // Gate crossfade for 'build' is pre-scheduled inside the lookahead window before crossing t=8.0
    for (let step = 71; step <= 79; step++) {
      mockCtx.currentTime = Number((step * 0.1).toFixed(4));
      await vi.advanceTimersByTimeAsync(100);
    }
    const scheduledFutureGateRamp = mockCtx.gains.some((g) =>
      g.gain.events.some(
        (e) => e.method === 'linearRampToValueAtTime' && e.value === 1 && e.time >= 8.0,
      ),
    );
    expect(scheduledFutureGateRamp).toBe(true);

    // Continue across transitionCycle = 4.0 (t = 7.9s -> 8.2s)
    for (let step = 80; step <= 82; step++) {
      mockCtx.currentTime = Number((step * 0.1).toFixed(4));
      await vi.advanceTimersByTimeAsync(100);
    }

    expect(frames[frames.length - 1].currentStageId).toBe('build');
    expect(frames[frames.length - 1].barInStage).toBe(0);
    // acid-main downbeat at cycle 4.0 (t ~ 8.05s) must have fired
    expect(frames.some((f) => f.currentStageId === 'build' && (f.activeVoicePulses['acid-main'] ?? 0) > 0)).toBe(true);

    evalSpy.mockRestore();
    unsub();
    engine.dispose();
  });

  it('switching to LOOP after the next Stage gate ramp was scheduled cancels it without a gain dip and stays on the current Stage', async () => {
    vi.useFakeTimers();
    const env = installWebAudioGlobals();
    cleanupGlobals = env.cleanup;

    const doc = getBerlinDoc();
    const flowDoc: PatchDocument = {
      ...doc,
      meta: { ...doc.meta, bpm: 120 },
      transport: { ...doc.transport, playMode: 'flow', activeStageId: 'intro' },
      nodes: doc.nodes.map((n) =>
        n.kind === 'stage' && n.id === 'intro' ? ({ ...n, bars: 4 } satisfies StageNode) : n,
      ),
    };

    const engine = createLiveStudioEngine();
    const stages: string[] = [];
    const unsub = engine.subscribeVisualFrame((f) => stages.push(f.currentStageId));
    await engine.start(flowDoc);
    const mockCtx = env.contexts[0];

    // 120 BPM, intro 4 bars => FLOW transition at t = 8.0s; at t = 7.9s its gate ramp is queued
    for (let step = 1; step <= 79; step++) {
      mockCtx.currentTime = Number((step * 0.1).toFixed(4));
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(
      mockCtx.gains.some((g) =>
        g.gain.events.some((e) => e.method === 'linearRampToValueAtTime' && e.value === 1 && e.time >= 8.0),
      ),
    ).toBe(true);

    engine.setPlayMode('loop');

    // Every Stage Gate is re-anchored at 7.9s to the value it is playing, then ramps to the same value
    const at = 7.9;
    const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
    const lastRampAtFadeEnd = (g: (typeof mockCtx.gains)[number]) =>
      g.gain.events.filter((e) => e.method === 'linearRampToValueAtTime' && near(e.time, at + 0.008)).at(-1);
    const reanchored = mockCtx.gains.filter((g) => lastRampAtFadeEnd(g) !== undefined);
    expect(reanchored.length).toBeGreaterThan(1);
    for (const gate of reanchored) {
      const anchor = gate.gain.events.filter((e) => e.method === 'setValueAtTime' && near(e.time, at)).at(-1);
      expect(anchor?.value).toBe(lastRampAtFadeEnd(gate)?.value);
    }
    const masterInput = engine.getMasterBus()!.input as unknown as MockNode;
    // Gates into the master: one per Stage plus one output gate per FX. Only the INTRO
    // gate and the Hall Space output (its pad drone plays in INTRO) stay open.
    const stageGates = reanchored.filter((g) => g.connected.has(masterInput));
    expect(stageGates.filter((g) => lastRampAtFadeEnd(g)?.value === 1)).toHaveLength(2);

    // Cross the old transition point: LOOP keeps the intro playing
    for (let step = 80; step <= 84; step++) {
      mockCtx.currentTime = Number((step * 0.1).toFixed(4));
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(stages.at(-1)).toBe('intro');

    unsub();
    engine.dispose();
  });

  it('keeps advancing Stages in a background tab where requestAnimationFrame never fires', async () => {
    vi.useFakeTimers();
    const env = installWebAudioGlobals();
    cleanupGlobals = env.cleanup;
    // A hidden tab: animation frames are requested but never delivered.
    const raf = vi.fn(() => 1);
    vi.stubGlobal('requestAnimationFrame', raf);
    vi.stubGlobal('cancelAnimationFrame', vi.fn());

    const doc = getBerlinDoc();
    const flowDoc: PatchDocument = {
      ...doc,
      meta: { ...doc.meta, bpm: 120 },
      transport: { ...doc.transport, playMode: 'flow', activeStageId: 'intro' },
      nodes: doc.nodes.map((n) =>
        n.kind === 'stage' && n.id === 'intro' ? ({ ...n, bars: 4 } satisfies StageNode) : n,
      ),
    };

    const engine = createLiveStudioEngine();
    const frames: Array<{ stage: string; bar: number }> = [];
    const unsub = engine.subscribeVisualFrame((f) => frames.push({ stage: f.currentStageId, bar: f.barInStage }));
    await engine.start(flowDoc);
    const mockCtx = env.contexts[0];
    const framesAfterStart = frames.length;
    expect(raf).toHaveBeenCalled();
    const setPatternSpy = vi.spyOn(strudelCore.Cyclist.prototype, 'setPattern');
    const evalSpy = vi.spyOn(strudelCore, 'evaluate');

    // 120 BPM, intro 4 bars => FLOW moves to BUILD at t = 8.0s. Only the 25 ms interval runs.
    for (let step = 1; step <= 79; step++) {
      mockCtx.currentTime = Number((step * 0.1).toFixed(4));
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(frames.length).toBe(framesAfterStart);
    // The BUILD pattern was pre-armed and its Stage gate ramp queued for the downbeat.
    const buildCode = compileStageForLive(flowDoc, 'build', 4).code;
    expect(evalSpy.mock.calls.some(([code]) => code === buildCode)).toBe(true);
    expect(
      mockCtx.gains.some((g) =>
        g.gain.events.some((e) => e.method === 'linearRampToValueAtTime' && e.value === 1 && e.time >= 8.0),
      ),
    ).toBe(true);

    // Cross the downbeat: the transition pattern hands over to BUILD, still without a frame.
    setPatternSpy.mockClear();
    for (let step = 80; step <= 84; step++) {
      mockCtx.currentTime = Number((step * 0.1).toFixed(4));
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(frames.length).toBe(framesAfterStart);
    expect(setPatternSpy).toHaveBeenCalled();

    // Back in the foreground the first frame already shows BUILD, bar 0.
    vi.unstubAllGlobals();
    engine.queueStage('build');
    expect(frames.at(-1)).toEqual({ stage: 'build', bar: 0 });
    // Scheduled hits cannot fake a meter: this context's PCM analysers return silence.
    expect(Object.values(engine.getVoiceLevels()).every((v) => v === 0)).toBe(true);

    unsub();
    engine.dispose();
  });
});
