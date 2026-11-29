import { describe, expect, it } from 'vitest';
import {
  getSuperdoughAudioController,
  setSuperdoughAudioController,
} from '@strudel/webaudio';
import type {
  Acid303SoundNode,
  DarkPadSoundNode,
  DriveChopFxNode,
  FilterFxNode,
  FilterRiserFxNode,
  HallSpaceFxNode,
  KickSoundNode,
  MasterNode,
  PatchDocument,
  RumbleFxNode,
  StageNode,
  StudioEdge,
  StudioNode,
  TapeDelayFxNode,
} from '../../src/model/schema';
import { analyzeTopology } from '../../src/model/topology';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';
import { StudioAudioController } from '../../src/audio/studio-controller';
import { MASTER_DRIVE_DB, createMasterBus } from '../../src/audio/master-bus';
import {
  computeAutoSendDryGain,
  computeRiserFrequency,
  computeSidechainCurve,
  createFxAudioGraph,
} from '../../src/audio/fx-graph';

interface ParamEvent {
  method:
    | 'setValueAtTime'
    | 'linearRampToValueAtTime'
    | 'exponentialRampToValueAtTime'
    | 'setTargetAtTime'
    | 'cancelScheduledValues';
  value?: number;
  time: number;
  timeConstant?: number;
}

class MockAudioParam {
  value: number;
  readonly events: ParamEvent[] = [];

  constructor(initialValue = 0) {
    this.value = initialValue;
  }

  setValueAtTime(value: number, startTime: number): this {
    if (!Number.isFinite(value) || !Number.isFinite(startTime)) {
      throw new TypeError(`Invalid setValueAtTime(${value}, ${startTime})`);
    }
    this.value = value;
    this.events.push({ method: 'setValueAtTime', value, time: startTime });
    return this;
  }

  linearRampToValueAtTime(value: number, endTime: number): this {
    if (!Number.isFinite(value) || !Number.isFinite(endTime)) {
      throw new TypeError(`Invalid linearRampToValueAtTime(${value}, ${endTime})`);
    }
    this.events.push({ method: 'linearRampToValueAtTime', value, time: endTime });
    return this;
  }

  exponentialRampToValueAtTime(value: number, endTime: number): this {
    if (!Number.isFinite(value) || value <= 0 || !Number.isFinite(endTime)) {
      throw new RangeError(`Invalid exponentialRampToValueAtTime(${value}, ${endTime})`);
    }
    this.events.push({ method: 'exponentialRampToValueAtTime', value, time: endTime });
    return this;
  }

  setTargetAtTime(target: number, startTime: number, timeConstant: number): this {
    if (
      !Number.isFinite(target) ||
      !Number.isFinite(startTime) ||
      !Number.isFinite(timeConstant) ||
      timeConstant <= 0
    ) {
      throw new TypeError(`Invalid setTargetAtTime(${target}, ${startTime}, ${timeConstant})`);
    }
    this.value = target;
    this.events.push({
      method: 'setTargetAtTime',
      value: target,
      time: startTime,
      timeConstant,
    });
    return this;
  }

  cancelScheduledValues(cancelTime: number): this {
    if (!Number.isFinite(cancelTime)) {
      throw new TypeError(`Invalid cancelScheduledValues(${cancelTime})`);
    }
    this.events.push({ method: 'cancelScheduledValues', time: cancelTime });
    return this;
  }
}

class MockAudioNode {
  readonly id: number;
  readonly kind: string;
  readonly context: MockAudioContext;
  channelCount = 2;
  channelCountMode = 'max';
  readonly connectedTo = new Set<MockAudioNode | MockAudioParam>();
  readonly connectHistory: (MockAudioNode | MockAudioParam)[] = [];
  disconnectCalls = 0;

  constructor(context: MockAudioContext, id: number, kind: string) {
    this.context = context;
    this.id = id;
    this.kind = kind;
  }

  connect(target: MockAudioNode | MockAudioParam): MockAudioNode | void {
    this.connectedTo.add(target);
    this.connectHistory.push(target);
    if (target instanceof MockAudioNode) {
      return target;
    }
    return undefined;
  }

  disconnect(target?: MockAudioNode | MockAudioParam): void {
    this.disconnectCalls += 1;
    if (target) {
      this.connectedTo.delete(target);
    } else {
      this.connectedTo.clear();
    }
  }
}

class MockGainNode extends MockAudioNode {
  readonly gain = new MockAudioParam(1);
}

class MockBiquadFilterNode extends MockAudioNode {
  type: BiquadFilterType = 'lowpass';
  readonly frequency = new MockAudioParam(350);
  readonly Q = new MockAudioParam(1);
  readonly gain = new MockAudioParam(0);
}

class MockDelayNode extends MockAudioNode {
  readonly delayTime = new MockAudioParam(0);
  readonly maxDelayTime: number;

  constructor(context: MockAudioContext, id: number, maxDelayTime = 1) {
    super(context, id, 'delay');
    this.maxDelayTime = maxDelayTime;
  }
}

class MockConvolverNode extends MockAudioNode {
  buffer: MockAudioBuffer | null = null;
  normalize = true;
}

class MockWaveShaperNode extends MockAudioNode {
  curve: Float32Array | null = null;
  oversample: OverSampleType = 'none';
}

class MockDynamicsCompressorNode extends MockAudioNode {
  readonly threshold = new MockAudioParam(-24);
  readonly knee = new MockAudioParam(30);
  readonly ratio = new MockAudioParam(12);
  readonly attack = new MockAudioParam(0.003);
  readonly release = new MockAudioParam(0.25);
}

class MockOscillatorNode extends MockAudioNode {
  type: OscillatorType = 'sine';
  readonly frequency = new MockAudioParam(440);
  started = false;
  stopped = false;
  startCount = 0;
  stopCount = 0;

  start(_when?: number): void {
    this.started = true;
    this.startCount += 1;
  }

  stop(_when?: number): void {
    if (!this.started) {
      throw new Error('Cannot stop oscillator before start');
    }
    this.stopped = true;
    this.stopCount += 1;
  }
}

class MockAudioBuffer {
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

  getChannelData(channel: number): Float32Array {
    return this.channels[channel];
  }
}

class MockAudioBufferSourceNode extends MockAudioNode {
  buffer: MockAudioBuffer | null = null;
  loop = false;
  started = false;
  stopped = false;
  startCount = 0;
  stopCount = 0;

  start(_when?: number): void {
    this.started = true;
    this.startCount += 1;
  }

  stop(_when?: number): void {
    if (!this.started) {
      throw new Error('Cannot stop buffer source before start');
    }
    this.stopped = true;
    this.stopCount += 1;
  }
}

class MockAnalyserNode extends MockAudioNode {
  fftSize = 2048;
  testWaveform: Float32Array | null = null;

  get frequencyBinCount(): number {
    return this.fftSize / 2;
  }

  getFloatTimeDomainData(array: Float32Array): void {
    array.fill(0);
    if (this.testWaveform) {
      const len = Math.min(array.length, this.testWaveform.length);
      for (let i = 0; i < len; i++) {
        array[i] = this.testWaveform[i];
      }
    }
  }
}

class MockDestinationNode extends MockAudioNode {
  maxChannelCount = 2;
}

class MockAudioContext {
  currentTime = 0;
  sampleRate = 48000;
  private nextId = 1;
  readonly destination: MockDestinationNode;
  readonly gains: MockGainNode[] = [];
  readonly biquads: MockBiquadFilterNode[] = [];
  readonly delays: MockDelayNode[] = [];
  readonly convolvers: MockConvolverNode[] = [];
  readonly waveShapers: MockWaveShaperNode[] = [];
  readonly compressors: MockDynamicsCompressorNode[] = [];
  readonly oscillators: MockOscillatorNode[] = [];
  readonly bufferSources: MockAudioBufferSourceNode[] = [];
  readonly analysers: MockAnalyserNode[] = [];

  constructor() {
    this.destination = new MockDestinationNode(this, 0, 'destination');
  }

  createGain(): GainNode {
    const node = new MockGainNode(this, this.nextId++, 'gain');
    this.gains.push(node);
    return node as unknown as GainNode;
  }

  createBiquadFilter(): BiquadFilterNode {
    const node = new MockBiquadFilterNode(this, this.nextId++, 'biquad');
    this.biquads.push(node);
    return node as unknown as BiquadFilterNode;
  }

  createDelay(maxDelayTime = 1): DelayNode {
    const node = new MockDelayNode(this, this.nextId++, maxDelayTime);
    this.delays.push(node);
    return node as unknown as DelayNode;
  }

  createConvolver(): ConvolverNode {
    const node = new MockConvolverNode(this, this.nextId++, 'convolver');
    this.convolvers.push(node);
    return node as unknown as ConvolverNode;
  }

  createWaveShaper(): WaveShaperNode {
    const node = new MockWaveShaperNode(this, this.nextId++, 'waveShaper');
    this.waveShapers.push(node);
    return node as unknown as WaveShaperNode;
  }

  createDynamicsCompressor(): DynamicsCompressorNode {
    const node = new MockDynamicsCompressorNode(this, this.nextId++, 'compressor');
    this.compressors.push(node);
    return node as unknown as DynamicsCompressorNode;
  }

  createOscillator(): OscillatorNode {
    const node = new MockOscillatorNode(this, this.nextId++, 'oscillator');
    this.oscillators.push(node);
    return node as unknown as OscillatorNode;
  }

  createBufferSource(): AudioBufferSourceNode {
    const node = new MockAudioBufferSourceNode(this, this.nextId++, 'bufferSource');
    this.bufferSources.push(node);
    return node as unknown as AudioBufferSourceNode;
  }

  createBuffer(numChannels: number, length: number, sampleRate: number): AudioBuffer {
    return new MockAudioBuffer(numChannels, length, sampleRate) as unknown as AudioBuffer;
  }

  createAnalyser(): AnalyserNode {
    const node = new MockAnalyserNode(this, this.nextId++, 'analyser');
    this.analysers.push(node);
    return node as unknown as AnalyserNode;
  }

  createChannelSplitter(): ChannelSplitterNode {
    return new MockAudioNode(this, this.nextId++, 'splitter') as unknown as ChannelSplitterNode;
  }

  asBaseAudioContext(): BaseAudioContext {
    return this as unknown as BaseAudioContext;
  }
}

function isReachable(from: MockAudioNode, target: MockAudioNode): boolean {
  const visited = new Set<MockAudioNode>();
  const queue: MockAudioNode[] = [from];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (curr === target) return true;
    if (visited.has(curr)) continue;
    visited.add(curr);
    for (const next of curr.connectedTo) {
      if (next instanceof MockAudioNode && !visited.has(next)) {
        queue.push(next);
      }
    }
  }
  return false;
}

/** Sum only the instantaneous dry paths; delay/convolver outputs have no dry contribution. */
function dryTransfer(from: MockAudioNode, target: MockAudioNode, atTime = 0): number {
  const walk = (node: MockAudioNode, seen: ReadonlySet<MockAudioNode>): number => {
    if (node === target) return 1;
    if (seen.has(node) || node instanceof MockDelayNode || node instanceof MockConvolverNode) return 0;
    const nextSeen = new Set(seen).add(node);
    let gain = node instanceof MockGainNode ? node.gain.value : 1;
    if (node instanceof MockGainNode) {
      for (const event of node.gain.events) {
        if (event.value !== undefined && event.time <= atTime) gain = event.value;
      }
    }
    let downstream = 0;
    for (const next of node.connectedTo) if (next instanceof MockAudioNode) downstream += walk(next, nextSeen);
    return gain * downstream;
  };
  return walk(from, new Set());
}

function zeroMixDelay(): TapeDelayFxNode {
  return { id: 'delay', kind: 'fx', fxType: 'tapeDelay', label: 'Delay', presetId: 'fx-tape-delay',
    position: { x: 400, y: 100 }, bypassed: false,
    params: { sync: '3/16', echoes: 0, mix: 0, darkness: 0.5 } };
}

function makeKick(id = 'kick', orbitId = 1): KickSoundNode {
  return {
    id,
    kind: 'sound',
    soundType: 'kick',
    role: 'pulse',
    label: 'Kick',
    presetId: 'kick-warehouse-909',
    orbitId,
    position: { x: 100, y: 100 },
    expanded: false,
    muted: false,
    solo: false,
    params: {
      sampleBank: 't909_bd',
      sampleIndex: 0,
      punch: 0.75,
      rumble: 0.5,
      drive: 0.3,
      subBlend: 0.6,
      subDecay: 0.4,
      pitchPunch: 0.5,
      rumbleTone: 0.4,
      sidechainTrigger: true,
      steps: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
    },
  };
}

function makeAcid(id = 'acid', orbitId = 2): Acid303SoundNode {
  return {
    id,
    kind: 'sound',
    soundType: 'acid303',
    role: 'bass',
    label: 'Acid',
    presetId: 'acid-303-peak',
    orbitId,
    position: { x: 100, y: 240 },
    expanded: false,
    muted: false,
    solo: false,
    params: {
      wave: 'sawtooth',
      tone: 0.55,
      bite: 0.7,
      drive: 0.4,
      envDepth: 0.75,
      decay: 0.45,
      slideDensity: 0.4,
      octave: 2,
      duckDepth: 0.6,
      steps: Array.from({ length: 16 }, (_, i) => ({
        active: i % 2 === 0,
        degree: i % 5,
        accent: i % 4 === 0,
        slide: false,
      })),
    },
  };
}

function makeDarkPad(id = 'pad', orbitId = 3): DarkPadSoundNode {
  return {
    id,
    kind: 'sound',
    soundType: 'darkPad',
    role: 'space',
    label: 'Dark Pad',
    presetId: 'pad-fm9-drone',
    orbitId,
    position: { x: 100, y: 380 },
    expanded: false,
    muted: false,
    solo: false,
    params: {
      mode: 'drone',
      darkness: 0.7,
      space: 0.75,
      motion: 0.4,
      progressionId: 'fm9_drone',
      attack: 0.35,
      release: 0.7,
      stabHits: 1,
      detune: 0.3,
      hpTrim: 0.3,
      duckDepth: 0.5,
    },
  };
}

function makeStage(id: string, bars: 4 | 8 | 16 | 32 = 8): StageNode {
  return {
    id,
    kind: 'stage',
    stageKind: id === 'build' ? 'build' : id === 'break' ? 'break' : 'main',
    label: id.toUpperCase(),
    bars,
    position: { x: 800, y: 120 },
  };
}

function makeMaster(): MasterNode {
  return {
    id: 'master',
    kind: 'master',
    label: 'Master',
    gain: 0.9,
    position: { x: 800, y: 500 },
  };
}

function makeDoc(
  nodes: StudioNode[],
  edges: StudioEdge[],
  opts: { bpm?: number; autoSidechain?: boolean; activeStageId?: string; stageOrder?: string[] } = {},
): PatchDocument {
  const stages = nodes.filter((n): n is StageNode => n.kind === 'stage');
  const stageOrder = opts.stageOrder ?? stages.map((s) => s.id);
  return {
    schemaVersion: 1,
    meta: {
      name: 'Test Rig',
      bpm: opts.bpm ?? 132,
      rootNote: 'F',
      scale: 'minor',
      swing: 0.06,
      autoSidechain: opts.autoSidechain ?? true,
    },
    transport: {
      playMode: 'loop',
      activeStageId: opts.activeStageId ?? stageOrder[0],
      stageQuantize: 'bar',
      editQuantize: 'beat',
    },
    stageOrder,
    nodes,
    edges,
  };
}

describe('mixed AUTO SEND dry routing', () => {
  it('taps sound PCM after mute and sidechain with matching Stage gates, only when enabled', () => {
    const ctx = new MockAudioContext();
    const doc = makeDoc([makeAcid(), makeStage('main'), makeStage('break'), makeMaster()], [
      { id: 'acid-main', source: 'acid', target: 'main' },
    ], { activeStageId: 'main' });
    const graph = createFxAudioGraph(ctx.asBaseAudioContext(), ctx.destination as unknown as AudioNode,
      { enableSoundMeters: true });
    graph.syncTopology(doc, analyzeTopology(doc));
    expect(ctx.analysers).toHaveLength(2);
    const orbit = graph.getOrbitInput(2) as unknown as MockAudioNode;
    expect(dryTransfer(orbit, ctx.analysers[0], 0)).toBeCloseTo(1);
    expect(dryTransfer(orbit, ctx.destination, 0)).toBeCloseTo(1);
    graph.triggerSidechain(1, 120);
    expect(dryTransfer(orbit, ctx.analysers[0], 1.006)).toBeCloseTo(0.4);
    graph.setActiveStageGate('break', 2);
    expect(dryTransfer(orbit, ctx.analysers[0], 3)).toBe(0);
    graph.setActiveStageGate('main', 4);
    const muted = { ...doc, nodes: doc.nodes.map((n) => n.id === 'acid' ? { ...n, muted: true } : n) };
    graph.applyMixState(muted, 120, 5);
    expect(dryTransfer(orbit, ctx.analysers[0], 6)).toBe(0);
    ctx.analysers[1].testWaveform = new Float32Array([0.75]);
    expect(graph.readSoundLevels(0.016).acid).toBe(0.75);
    graph.resetSoundLevels();
    expect(graph.soundLevels.acid).toBe(0);
    graph.syncTopology({ ...doc, edges: [] }, analyzeTopology({ ...doc, edges: [] }));
    expect(graph.soundLevels).toEqual({});
    expect(ctx.analysers.every((a) => a.disconnectCalls === 1)).toBe(true);
    graph.dispose();

    const offlineCtx = new MockAudioContext();
    const offline = createFxAudioGraph(offlineCtx.asBaseAudioContext(), offlineCtx.destination as unknown as AudioNode);
    offline.syncTopology(doc, analyzeTopology(doc));
    expect(offlineCtx.analysers).toHaveLength(0);
    expect(offline.readSoundLevels(0.016)).toEqual({});
    offline.dispose();
  });

  it('keeps Kick dry once and Acid inline when both feed the same delay', () => {
    const ctx = new MockAudioContext();
    const graph = createFxAudioGraph(ctx.asBaseAudioContext(), ctx.destination as unknown as AudioNode);
    const doc = makeDoc([makeKick(), makeAcid(), zeroMixDelay(), makeStage('main'), makeMaster()], [
      { id: 'direct', source: 'kick', target: 'main' },
      { id: 'kick-delay', source: 'kick', target: 'delay' },
      { id: 'acid-delay', source: 'acid', target: 'delay' },
      { id: 'delay-main', source: 'delay', target: 'main' },
    ], { activeStageId: 'main' });
    graph.syncTopology(doc, analyzeTopology(doc));
    expect(dryTransfer(graph.getOrbitInput(1) as unknown as MockAudioNode, ctx.destination)).toBeCloseTo(1);
    expect(dryTransfer(graph.getOrbitInput(2) as unknown as MockAudioNode, ctx.destination)).toBeCloseTo(1);
    // One ping-pong tape delay owns two delay lines
    expect(ctx.delays).toHaveLength(2);
    graph.dispose();
  });

  it('chooses send vs inline dry per stage even when the shared delay feeds another FX', () => {
    const ctx = new MockAudioContext();
    const graph = createFxAudioGraph(ctx.asBaseAudioContext(), ctx.destination as unknown as AudioNode);
    const filter: FilterFxNode = { id: 'filter', kind: 'fx', fxType: 'filter', label: 'Filter', presetId: 'fx-filter',
      position: { x: 500, y: 100 }, bypassed: true, params: { mode: 'lowpass', tone: 1, resonance: 0, autoMove: 0 } };
    const doc = makeDoc([makeKick(), zeroMixDelay(), filter, makeStage('main'), makeStage('build'), makeMaster()], [
      { id: 'direct', source: 'kick', target: 'main' },
      { id: 'kick-delay', source: 'kick', target: 'delay' },
      { id: 'delay-filter', source: 'delay', target: 'filter' },
      { id: 'filter-main', source: 'filter', target: 'main' },
      { id: 'delay-build', source: 'delay', target: 'build' },
    ], { activeStageId: 'main', stageOrder: ['main', 'build'] });
    graph.syncTopology(doc, analyzeTopology(doc));
    const input = graph.getOrbitInput(1) as unknown as MockAudioNode;
    expect(dryTransfer(input, ctx.destination)).toBeCloseTo(1);
    graph.setActiveStageGate('build', 1);
    expect(dryTransfer(input, ctx.destination, 2)).toBeCloseTo(1);
    graph.scheduleOfflineAutomation(doc, analyzeTopology(doc), 120, []);
    expect(dryTransfer(input, ctx.destination, 17)).toBeCloseTo(1);
    graph.dispose();
  });

  it('refreshes live Duck controls without rebuilding or disconnecting the graph', () => {
    const ctx = new MockAudioContext();
    const graph = createFxAudioGraph(ctx.asBaseAudioContext(), ctx.destination as unknown as AudioNode);
    const acid = makeAcid();
    const doc = makeDoc([acid, makeStage('main'), makeMaster()], [{ id: 'a-main', source: 'acid', target: 'main' }]);
    graph.syncTopology(doc, analyzeTopology(doc));
    const input = graph.getOrbitInput(acid.orbitId) as unknown as MockAudioNode;
    const ducker = [...input.connectedTo][0] as MockGainNode;
    const gainCount = ctx.gains.length;
    graph.updateSoundParams({ ...acid, params: { ...acid.params, duckDepth: 1 } });
    graph.triggerSidechain(1, 120);
    expect(ducker.gain.events.some((event) => event.method === 'exponentialRampToValueAtTime' && event.value === 0.01)).toBe(true);
    graph.updateSoundParams({ ...acid, params: { ...acid.params, duckDepth: 0 } });
    const before = ducker.gain.events.length;
    graph.triggerSidechain(2, 120);
    expect(ducker.gain.events).toHaveLength(before);
    expect(ctx.gains).toHaveLength(gainCount);
    expect(input.disconnectCalls).toBe(0);
    graph.dispose();
  });
});

describe('pure DSP math helpers', () => {
  it('computeRiserFrequency handles openUp, closeDown, tensionRise and safely clamps out-of-range and NaN inputs', () => {
    const startHz = 180;
    const endHz = 11000;

    // openUp rises exponentially start -> end
    expect(computeRiserFrequency('openUp', startHz, endHz, 0)).toBeCloseTo(startHz, 3);
    expect(computeRiserFrequency('openUp', startHz, endHz, 1)).toBeCloseTo(endHz, 3);
    const openMid = computeRiserFrequency('openUp', startHz, endHz, 0.5);
    expect(openMid).toBeCloseTo(Math.sqrt(startHz * endHz), 1);

    // closeDown falls end -> start
    expect(computeRiserFrequency('closeDown', startHz, endHz, 0)).toBeCloseTo(endHz, 3);
    expect(computeRiserFrequency('closeDown', startHz, endHz, 1)).toBeCloseTo(startHz, 3);
    expect(computeRiserFrequency('closeDown', startHz, endHz, 0.5)).toBeCloseTo(
      Math.sqrt(startHz * endHz),
      1,
    );

    // tensionRise rises gently for first 75% then accelerates in last 25%
    const tr0 = computeRiserFrequency('tensionRise', startHz, endHz, 0);
    const tr50 = computeRiserFrequency('tensionRise', startHz, endHz, 0.5);
    const tr75 = computeRiserFrequency('tensionRise', startHz, endHz, 0.75);
    const tr90 = computeRiserFrequency('tensionRise', startHz, endHz, 0.9);
    const tr100 = computeRiserFrequency('tensionRise', startHz, endHz, 1);
    const open75 = computeRiserFrequency('openUp', startHz, endHz, 0.75);
    expect(tr0).toBeCloseTo(startHz, 3);
    expect(tr100).toBeCloseTo(endHz, 3);
    expect(tr50).toBeGreaterThan(tr0);
    expect(tr75).toBeGreaterThan(tr50);
    expect(tr75).toBeLessThan(open75);
    expect(tr90).toBeGreaterThan(tr75);
    expect(tr100 - tr75).toBeGreaterThan(tr75 - tr0);

    // Clamping & NaN / Infinity safety
    expect(computeRiserFrequency('openUp', startHz, endHz, -2)).toBeCloseTo(startHz, 3);
    expect(computeRiserFrequency('openUp', startHz, endHz, 5)).toBeCloseTo(endHz, 3);
    expect(computeRiserFrequency('openUp', startHz, endHz, Number.NaN)).toBeCloseTo(startHz, 3);
    expect(computeRiserFrequency('openUp', startHz, endHz, Number.POSITIVE_INFINITY)).toBeCloseTo(
      endHz,
      3,
    );
    expect(computeRiserFrequency('openUp', startHz, endHz, Number.NEGATIVE_INFINITY)).toBeCloseTo(
      startHz,
      3,
    );
    expect(Number.isFinite(computeRiserFrequency('openUp', 0, -50, 0.5))).toBe(true);
    expect(computeRiserFrequency('openUp', 0, 1000, 0)).toBeGreaterThanOrEqual(20);
  });

  it('computeAutoSendDryGain forces 0 on parallel AUTO SEND while honoring inline rumble dryPass and 0 on serial filters', () => {
    expect(computeAutoSendDryGain('hallSpace', true, true)).toBe(0);
    expect(computeAutoSendDryGain('tapeDelay', true, true)).toBe(0);
    expect(computeAutoSendDryGain('rumble', true, true)).toBe(0);
    expect(computeAutoSendDryGain('rumble', false, true)).toBe(0);

    expect(computeAutoSendDryGain('rumble', true, false)).toBe(1);
    expect(computeAutoSendDryGain('rumble', false, false)).toBe(0);

    expect(computeAutoSendDryGain('filter', true, false)).toBe(0);
    expect(computeAutoSendDryGain('filter', true, true)).toBe(0);
    expect(computeAutoSendDryGain('filterRiser', true, false)).toBe(0);
    expect(computeAutoSendDryGain('filterRiser', true, true)).toBe(0);

    expect(computeAutoSendDryGain('hallSpace', true, false)).toBe(1);
    expect(computeAutoSendDryGain('tapeDelay', true, false)).toBe(1);
  });

  it('computeSidechainCurve guarantees minGain >= 0.01 and BPM-proportional releaseSec', () => {
    const deep = computeSidechainCurve(120, 1);
    expect(deep.minGain).toBeGreaterThanOrEqual(0.01);
    expect(deep.minGain).toBeLessThan(0.05);
    expect(deep.attackSec).toBeGreaterThan(0);
    expect(deep.releaseSec).toBeCloseTo((60 / 120) * 0.65, 3);

    const overDepth = computeSidechainCurve(300, 2.5);
    expect(overDepth.minGain).toBeGreaterThanOrEqual(0.01);
    expect(overDepth.releaseSec).toBeCloseTo((60 / 220) * 0.65, 3);

    const lowBpm = computeSidechainCurve(20, 0);
    expect(lowBpm.minGain).toBe(1);
    expect(lowBpm.releaseSec).toBeCloseTo((60 / 60) * 0.65, 3);

    const safeNan = computeSidechainCurve(Number.NaN, Number.NaN);
    expect(safeNan.minGain).toBeGreaterThanOrEqual(0.01);
    expect(Number.isFinite(safeNan.releaseSec)).toBe(true);
  });
});

describe('StudioAudioController', () => {
  it('routes newly created orbits to onOrbitCreated instead of destination and stays compatible with superdough', () => {
    const mockCtx = new MockAudioContext();
    const tappedOrbits: { orbitNum: number; output: GainNode }[] = [];
    const fallback = mockCtx.createGain();

    const controller = new StudioAudioController(
      mockCtx.asBaseAudioContext(),
      (orbitNum, orbitOutput) => {
        tappedOrbits.push({ orbitNum, output: orbitOutput });
      },
      fallback,
    );

    setSuperdoughAudioController(controller);
    expect(getSuperdoughAudioController()).toBe(controller);

    const orbit1 = controller.getOrbit(1);
    const orbit1Again = controller.getOrbit(1);
    expect(orbit1Again).toBe(orbit1);
    expect(tappedOrbits).toHaveLength(1);
    expect(tappedOrbits[0].orbitNum).toBe(1);
    expect(tappedOrbits[0].output).toBe(orbit1.output);

    const orbitOutMock = orbit1.output as unknown as MockGainNode;
    expect(orbitOutMock.connectedTo.has(mockCtx.destination)).toBe(false);
    expect(orbitOutMock.connectedTo.has(fallback as unknown as MockAudioNode)).toBe(false);

    // Missing tap handler falls back to fallbackDestination, never directly to ctx.destination
    const fallbackController = new StudioAudioController(
      mockCtx.asBaseAudioContext(),
      undefined,
      fallback,
    );
    const orbit2 = fallbackController.getOrbit(2);
    expect((orbit2.output as unknown as MockGainNode).connectedTo.has(fallback as unknown as MockAudioNode)).toBe(
      true,
    );
    expect((orbit2.output as unknown as MockGainNode).connectedTo.has(mockCtx.destination)).toBe(false);

    // Bus, duck (including missing orbit), and orbit fx helpers must never throw
    const bus = controller.getBus(3);
    expect(controller.getBus(3)).toBe(bus);
    expect(() => controller.duck([1, 999], 0.2, 0.005, 0.1, 0.7)).not.toThrow();
    expect(() => orbit1.connectToOutput(mockCtx.createGain())).not.toThrow();
    expect(() => orbit1.sendReverb(mockCtx.createGain(), 0.3)).not.toThrow();
    expect(() => orbit1.sendDelay(mockCtx.createGain(), 0.25)).not.toThrow();

    controller.reset();
    expect(Object.keys(controller.nodes)).toHaveLength(0);
    expect(Object.keys(controller.buses)).toHaveLength(0);
  });
});

describe('MasterBus', () => {
  it('builds HPF 28Hz -> Soft Glue -> Safety Limiter -> Soft Clip -> Brickwall -> Analyser chain, smooths gain, and reads levels', () => {
    const mockCtx = new MockAudioContext();
    const dest = mockCtx.destination as unknown as AudioNode;
    const master = createMasterBus(mockCtx.asBaseAudioContext(), dest);

    expect(mockCtx.biquads).toHaveLength(1);
    expect(mockCtx.biquads[0].type).toBe('highpass');
    expect(mockCtx.biquads[0].frequency.value).toBe(28);

    expect(mockCtx.compressors).toHaveLength(2);
    const [glue, limiter] = mockCtx.compressors;
    expect(glue.threshold.value).toBe(-8);
    expect(glue.knee.value).toBe(10);
    expect(glue.ratio.value).toBe(2);
    expect(glue.attack.value).toBeCloseTo(0.008, 4);
    expect(glue.release.value).toBeCloseTo(0.14, 4);

    expect(limiter.threshold.value).toBeCloseTo(-1.2, 2);
    expect(limiter.knee.value).toBe(0);
    expect(limiter.ratio.value).toBe(20);
    expect(limiter.attack.value).toBeCloseTo(0.001, 4);
    expect(limiter.release.value).toBeCloseTo(0.06, 4);

    expect(mockCtx.analysers).toHaveLength(1);
    const analyser = mockCtx.analysers[0];
    expect(analyser.fftSize).toBe(256);

    // input -> fixed drive -> hpf -> glue -> limiter
    const inputMock = master.input as unknown as MockGainNode;
    const inputTargets = [...inputMock.connectedTo] as unknown as MockGainNode[];
    expect(inputTargets).toHaveLength(1);
    const drive = inputTargets[0];
    expect(drive.gain.value).toBeCloseTo(10 ** (MASTER_DRIVE_DB / 20), 6);
    expect(drive.connectedTo.has(mockCtx.biquads[0])).toBe(true);
    expect(mockCtx.biquads[0].connectedTo.has(glue)).toBe(true);
    expect(glue.connectedTo.has(limiter)).toBe(true);
    expect(limiter.connectedTo.has(analyser)).toBe(false);

    expect(mockCtx.waveShapers).toHaveLength(2);
    const [softClip, brickwall] = mockCtx.waveShapers;
    expect(softClip.oversample).toBe('4x');
    expect(brickwall.oversample).toBe('4x');
    // limiter -> pre-gain -> soft clip -> range gain -> brickwall -> analyser
    const limiterTargets = [...limiter.connectedTo] as unknown as MockGainNode[];
    expect(limiterTargets).toHaveLength(1);
    expect(limiterTargets[0].connectedTo.has(softClip)).toBe(true);
    const softClipTargets = [...softClip.connectedTo] as unknown as MockGainNode[];
    expect(softClipTargets).toHaveLength(1);
    expect(softClipTargets[0].connectedTo.has(brickwall)).toBe(true);
    expect(brickwall.connectedTo.has(analyser)).toBe(true);
    expect(analyser.connectedTo.has(mockCtx.destination)).toBe(true);

    master.setGain(0.85, 1.5);
    expect(
      inputMock.gain.events.some(
        (e) => e.method === 'setTargetAtTime' && e.value === 0.85 && e.time === 1.5 && e.timeConstant === 0.02,
      ),
    ).toBe(true);

    analyser.testWaveform = new Float32Array([0, 0.25, -0.62, 0.4]);
    const levels = master.readLevels();
    expect(levels.peakL).toBeCloseTo(0.62, 3);
    expect(levels.peakR).toBeCloseTo(0.62, 3);
    expect(levels.waveform.length).toBe(256);

    master.disconnect();
    expect(inputMock.connectedTo.size).toBe(0);
    expect(analyser.connectedTo.size).toBe(0);

    // Offline option disables analyser from signal chain
    const offlineCtx = new MockAudioContext();
    const offlineMaster = createMasterBus(
      offlineCtx.asBaseAudioContext(),
      offlineCtx.destination as unknown as AudioNode,
      { enableAnalyser: false },
    );
    expect(offlineCtx.waveShapers).toHaveLength(2);
    expect(offlineCtx.waveShapers[1].connectedTo.has(offlineCtx.destination)).toBe(true);
    expect(offlineMaster.readLevels().peakL).toBe(0);
  });
});

describe('FxAudioGraph', () => {
  it('keeps getOrbitInput(orbitId) persistent across repeated syncTopology calls', () => {
    const mockCtx = new MockAudioContext();
    const dest = mockCtx.createGain();
    const graph = createFxAudioGraph(mockCtx.asBaseAudioContext(), dest);

    const orbit1 = graph.getOrbitInput(1);
    const doc1 = makeDoc([makeKick('kick', 1), makeStage('main', 16), makeMaster()], [
      { id: 'e1', source: 'kick', target: 'main' },
    ]);
    graph.syncTopology(doc1, analyzeTopology(doc1));

    const orbit1AfterFirst = graph.getOrbitInput(1);
    expect(orbit1AfterFirst).toBe(orbit1);

    const fxRiser: FilterRiserFxNode = {
      id: 'fx-riser',
      kind: 'fx',
      fxType: 'filterRiser',
      label: 'Riser',
      presetId: 'fx-filter-riser',
      position: { x: 400, y: 120 },
      bypassed: false,
      params: { shape: 'openUp', startHz: 180, endHz: 11000, noiseLift: 0.7 },
    };
    const doc2 = makeDoc(
      [makeKick('kick', 1), fxRiser, makeStage('main', 16), makeMaster()],
      [
        { id: 'e1', source: 'kick', target: 'fx-riser' },
        { id: 'e2', source: 'fx-riser', target: 'main' },
      ],
    );
    graph.syncTopology(doc2, analyzeTopology(doc2));

    expect(graph.getOrbitInput(1)).toBe(orbit1);
    expect(isReachable(orbit1 as unknown as MockAudioNode, dest as unknown as MockAudioNode)).toBe(
      true,
    );

    graph.dispose();
  });

  it('instantiates fan-in FX once (Kick + Acid -> Filter Riser -> BUILD) without duplicate noise sources', () => {
    const mockCtx = new MockAudioContext();
    const dest = mockCtx.createGain();
    const graph = createFxAudioGraph(mockCtx.asBaseAudioContext(), dest);

    const riser: FilterRiserFxNode = {
      id: 'fx-riser',
      kind: 'fx',
      fxType: 'filterRiser',
      label: 'Build Riser',
      presetId: 'fx-filter-riser',
      position: { x: 450, y: 200 },
      bypassed: false,
      params: { shape: 'openUp', startHz: 180, endHz: 11000, noiseLift: 0.72 },
    };

    const doc = makeDoc(
      [
        makeKick('kick', 1),
        makeAcid('acid', 2),
        riser,
        makeStage('build', 8),
        makeMaster(),
      ],
      [
        { id: 'e1', source: 'kick', target: 'fx-riser' },
        { id: 'e2', source: 'acid', target: 'fx-riser' },
        { id: 'e3', source: 'fx-riser', target: 'build' },
      ],
      { activeStageId: 'build' },
    );

    graph.syncTopology(doc, analyzeTopology(doc));

    // Only ONE BufferSourceNode for Filter Riser white-noise loop despite 2 upstream Sound Nodes
    expect(mockCtx.bufferSources).toHaveLength(1);
    expect(mockCtx.bufferSources[0].loop).toBe(true);
    expect(mockCtx.bufferSources[0].started).toBe(true);

    const kickIn = graph.getOrbitInput(1) as unknown as MockAudioNode;
    const acidIn = graph.getOrbitInput(2) as unknown as MockAudioNode;
    expect(isReachable(kickIn, dest as unknown as MockAudioNode)).toBe(true);
    expect(isReachable(acidIn, dest as unknown as MockAudioNode)).toBe(true);

    // Filter Riser creates 2 BiquadFilters (main sweep LPF + noise lift HPF)
    expect(mockCtx.biquads).toHaveLength(2);

    graph.dispose();
    expect(mockCtx.bufferSources[0].stopped).toBe(true);
  });

  it('routes standalone Filter Riser (0 upstream sounds, noiseLift > 0) into Stage Gate and sweeps safely on updateStageProgress', () => {
    const mockCtx = new MockAudioContext();
    const dest = mockCtx.createGain();
    const graph = createFxAudioGraph(mockCtx.asBaseAudioContext(), dest);

    const riser: FilterRiserFxNode = {
      id: 'fx-riser-solo',
      kind: 'fx',
      fxType: 'filterRiser',
      label: 'Solo Noise Riser',
      presetId: 'fx-filter-riser',
      position: { x: 450, y: 200 },
      bypassed: false,
      params: { shape: 'tensionRise', startHz: 200, endHz: 10000, noiseLift: 0.8 },
    };

    const doc = makeDoc(
      [riser, makeStage('build', 8), makeMaster()],
      [{ id: 'e1', source: 'fx-riser-solo', target: 'build' }],
      { activeStageId: 'build' },
    );

    graph.syncTopology(doc, analyzeTopology(doc));

    expect(mockCtx.bufferSources).toHaveLength(1);
    expect(isReachable(mockCtx.bufferSources[0], dest as unknown as MockAudioNode)).toBe(true);

    graph.updateStageProgress('build', 0.8, 2.0);
    graph.updateStageProgress('build', Number.NaN, 2.5);

    const noiseHpf = mockCtx.biquads.find((b) => b.type === 'highpass');
    expect(noiseHpf).toBeDefined();
    expect(
      noiseHpf!.frequency.events.some(
        (e) => e.method === 'setTargetAtTime' && e.time === 2.0 && (e.value ?? 0) > 1000,
      ),
    ).toBe(true);

    graph.dispose();
  });

  it('crossfades active and inactive Stage Gates with 8ms transition on setActiveStageGate', () => {
    const mockCtx = new MockAudioContext();
    const dest = mockCtx.createGain();
    const graph = createFxAudioGraph(mockCtx.asBaseAudioContext(), dest);

    const doc = makeDoc(
      [makeKick('kick', 1), makeStage('intro', 8), makeStage('main', 16), makeMaster()],
      [
        { id: 'e1', source: 'kick', target: 'intro' },
        { id: 'e2', source: 'kick', target: 'main' },
      ],
      { activeStageId: 'intro' },
    );

    graph.syncTopology(doc, analyzeTopology(doc));

    // Find the two stage gate GainNodes directly connected to dest
    const stageGates = mockCtx.gains.filter((g) => g.connectedTo.has(dest as unknown as MockAudioNode));
    expect(stageGates).toHaveLength(2);

    graph.setActiveStageGate('main', 4.0);

    const rampsToOne = stageGates.filter((g) =>
      g.gain.events.some(
        (e) =>
          e.method === 'linearRampToValueAtTime' &&
          e.value === 1 &&
          Math.abs(e.time - 4.008) < 1e-6,
      ),
    );
    const rampsToZero = stageGates.filter((g) =>
      g.gain.events.some(
        (e) =>
          e.method === 'linearRampToValueAtTime' &&
          e.value === 0 &&
          Math.abs(e.time - 4.008) < 1e-6,
      ),
    );

    expect(rampsToOne).toHaveLength(1);
    expect(rampsToZero).toHaveLength(1);

    graph.dispose();
  });

  it('re-asserting the playing Stage before a queued future crossfade starts from the audible value (no dip)', () => {
    const mockCtx = new MockAudioContext();
    const dest = mockCtx.createGain();
    const graph = createFxAudioGraph(mockCtx.asBaseAudioContext(), dest);

    const doc = makeDoc(
      [makeKick('kick', 1), makeStage('intro', 8), makeStage('main', 16), makeMaster()],
      [
        { id: 'e1', source: 'kick', target: 'intro' },
        { id: 'e2', source: 'kick', target: 'main' },
      ],
      { activeStageId: 'intro' },
    );
    graph.syncTopology(doc, analyzeTopology(doc));
    const [introGate, mainGate] = mockCtx.gains.filter((g) =>
      g.connectedTo.has(dest as unknown as MockAudioNode),
    );

    // Pre-armed transition: crossfade to main queued at t=8.0
    graph.setActiveStageGate('main', 8.0);
    // Transition cancelled at t=7.9 (still on intro): intro must hold 1, main must hold 0
    graph.setActiveStageGate('intro', 7.9);

    const anchorAt = (events: typeof introGate.gain.events) =>
      events.filter((e) => e.method === 'setValueAtTime' && Math.abs(e.time - 7.9) < 1e-6);
    expect(anchorAt(introGate.gain.events).map((e) => e.value)).toEqual([1]);
    expect(anchorAt(mainGate.gain.events).map((e) => e.value)).toEqual([0]);

    // Mid-crossfade re-target starts from the interpolated value
    graph.setActiveStageGate('main', 9.0);
    graph.setActiveStageGate('intro', 9.004);
    const mid = introGate.gain.events.filter(
      (e) => e.method === 'setValueAtTime' && Math.abs(e.time - 9.004) < 1e-6,
    );
    expect(mid).toHaveLength(1);
    expect(mid[0].value).toBeCloseTo(0.5, 6);

    graph.dispose();
  });

  it('handles AUTO SEND dry muting, TapeDelay feedback clamp <= 0.85, HallSpace, and DriveChop gating', () => {
    const mockCtx = new MockAudioContext();
    const dest = mockCtx.createGain();
    const graph = createFxAudioGraph(mockCtx.asBaseAudioContext(), dest);

    const rumble: RumbleFxNode = {
      id: 'fx-rumble',
      kind: 'fx',
      fxType: 'rumble',
      label: 'Rumble',
      presetId: 'fx-rumble',
      position: { x: 400, y: 100 },
      bypassed: false,
      params: { subLevel: 0.75, roomSize: 0.6, tone: 0.4, dryPass: true },
    };
    const delay: TapeDelayFxNode = {
      id: 'fx-delay',
      kind: 'fx',
      fxType: 'tapeDelay',
      label: 'Tape Delay',
      presetId: 'fx-tape-delay',
      position: { x: 400, y: 220 },
      bypassed: false,
      params: { sync: '3/16', echoes: 1.4, mix: 0.45, darkness: 0.5 },
    };
    const hall: HallSpaceFxNode = {
      id: 'fx-hall',
      kind: 'fx',
      fxType: 'hallSpace',
      label: 'Hall',
      presetId: 'fx-hall-space',
      position: { x: 400, y: 340 },
      bypassed: false,
      params: { size: 0.8, mix: 0.5, lowCutHz: 180 },
    };
    const driveChop: DriveChopFxNode = {
      id: 'fx-drive',
      kind: 'fx',
      fxType: 'driveChop',
      label: 'Drive & Chop',
      presetId: 'fx-drive-chop',
      position: { x: 400, y: 460 },
      bypassed: false,
      params: { grit: 0.6, chop: '16th', mix: 0.5 },
    };
    const filterFx: FilterFxNode = {
      id: 'fx-filter',
      kind: 'fx',
      fxType: 'filter',
      label: 'Filter',
      presetId: 'fx-filter',
      position: { x: 400, y: 580 },
      bypassed: false,
      params: { mode: 'lowpass', tone: 0.5, resonance: 0.4, autoMove: 0.5 },
    };

    const doc = makeDoc(
      [
        makeKick('kick', 1),
        makeAcid('acid', 2),
        makeDarkPad('pad', 3),
        rumble,
        delay,
        hall,
        driveChop,
        filterFx,
        makeStage('main', 16),
        makeMaster(),
      ],
      [
        // Kick has BOTH direct wire and rumble send -> rumble is AUTO SEND
        { id: 'e1', source: 'kick', target: 'main' },
        { id: 'e2', source: 'kick', target: 'fx-rumble' },
        { id: 'e3', source: 'fx-rumble', target: 'main' },
        // Acid goes inline through filter -> delay -> driveChop -> main
        { id: 'e4', source: 'acid', target: 'fx-filter' },
        { id: 'e5', source: 'fx-filter', target: 'fx-delay' },
        { id: 'e6', source: 'fx-delay', target: 'fx-drive' },
        { id: 'e7', source: 'fx-drive', target: 'main' },
        // Pad goes direct + hall send -> hall is AUTO SEND
        { id: 'e8', source: 'pad', target: 'main' },
        { id: 'e9', source: 'pad', target: 'fx-hall' },
        { id: 'e10', source: 'fx-hall', target: 'main' },
      ],
      { bpm: 120, activeStageId: 'main' },
    );

    graph.syncTopology(doc, analyzeTopology(doc));

    // Tape delay: 3/16 of 120 BPM bar (2.0s) = 0.375s, feedback clamped <= 0.85
    // Ping-pong: two delay lines, both at the synced time
    expect(mockCtx.delays).toHaveLength(2);
    expect(mockCtx.delays[0].delayTime.value).toBeCloseTo(0.375, 3);
    expect(mockCtx.delays[1].delayTime.value).toBeCloseTo(0.375, 3);
    const delayFeedbackGain = mockCtx.gains.find(
      (g) =>
        g.connectedTo.has(mockCtx.delays[0]) &&
        mockCtx.biquads.some((b) => b.connectedTo.has(g)),
    );
    expect(delayFeedbackGain).toBeDefined();
    expect(delayFeedbackGain!.gain.value).toBeLessThanOrEqual(0.85);

    // Rumble has one ConvolverNode; Hall has two so a new IR can crossfade in. All hold a
    // deterministic stereo IR buffer.
    expect(mockCtx.convolvers).toHaveLength(3);
    for (const conv of mockCtx.convolvers) {
      expect(conv.buffer).not.toBeNull();
      expect(conv.buffer!.numberOfChannels).toBe(2);
    }

    // Drive & Chop created WaveShaperNode with 2x oversample
    expect(mockCtx.waveShapers).toHaveLength(1);
    expect(mockCtx.waveShapers[0].oversample).toBe('2x');
    expect(mockCtx.waveShapers[0].curve).not.toBeNull();

    // Filter autoMove created 1 OscillatorNode
    expect(mockCtx.oscillators).toHaveLength(1);
    expect(mockCtx.oscillators[0].started).toBe(true);

    // scheduleChopGate schedules periodic linear ramps on chopGateGain
    graph.scheduleChopGate(0, 1.0, 120);
    const chopGated = mockCtx.gains.some(
      (g) => g.gain.events.filter((e) => e.method === 'linearRampToValueAtTime').length >= 4,
    );
    expect(chopGated).toBe(true);

    graph.dispose();
    expect(mockCtx.oscillators[0].stopped).toBe(true);
  });

  it('triggers sidechain exponentialRampToValueAtTime on bass/space/rumble when bakeSidechain is true and skips when false', () => {
    const rumble: RumbleFxNode = {
      id: 'fx-rumble',
      kind: 'fx',
      fxType: 'rumble',
      label: 'Rumble',
      presetId: 'fx-rumble',
      position: { x: 400, y: 100 },
      bypassed: false,
      params: { subLevel: 0.75, roomSize: 0.6, tone: 0.4, dryPass: true },
    };

    const doc = makeDoc(
      [
        makeKick('kick', 1),
        makeAcid('acid', 2),
        makeDarkPad('pad', 3),
        rumble,
        makeStage('main', 16),
        makeMaster(),
      ],
      [
        { id: 'e1', source: 'kick', target: 'fx-rumble' },
        { id: 'e2', source: 'fx-rumble', target: 'main' },
        { id: 'e3', source: 'acid', target: 'main' },
        { id: 'e4', source: 'pad', target: 'main' },
      ],
      { bpm: 132, autoSidechain: true, activeStageId: 'main' },
    );
    const topology = analyzeTopology(doc);

    // 1) bakeSidechain: true (default)
    const liveCtx = new MockAudioContext();
    const liveGraph = createFxAudioGraph(liveCtx.asBaseAudioContext(), liveCtx.createGain(), {
      bakeSidechain: true,
    });
    liveGraph.syncTopology(doc, topology);
    liveGraph.triggerSidechain(1.0, 132);

    const duckedGains = liveCtx.gains.filter((g) =>
      g.gain.events.some(
        (e) =>
          e.method === 'exponentialRampToValueAtTime' &&
          (e.value ?? 1) >= 0.01 &&
          (e.value ?? 1) < 1,
      ),
    );
    // Acid (bass) + Pad (space) + Rumble wet ducker = 3 ducked buses
    expect(duckedGains).toHaveLength(3);
    liveGraph.dispose();

    // 2) bakeSidechain: false (for dry Ableton stem export)
    const stemCtx = new MockAudioContext();
    const stemGraph = createFxAudioGraph(stemCtx.asBaseAudioContext(), stemCtx.createGain(), {
      bakeSidechain: false,
    });
    stemGraph.syncTopology(doc, topology);
    stemGraph.triggerSidechain(1.0, 132);

    const stemDucked = stemCtx.gains.filter((g) =>
      g.gain.events.some((e) => e.method === 'exponentialRampToValueAtTime'),
    );
    expect(stemDucked).toHaveLength(0);
    stemGraph.dispose();

    // 3) doc.meta.autoSidechain: false skips ducking even when bakeSidechain: true
    const offDoc = { ...doc, meta: { ...doc.meta, autoSidechain: false } };
    const offCtx = new MockAudioContext();
    const offGraph = createFxAudioGraph(offCtx.asBaseAudioContext(), offCtx.createGain(), {
      bakeSidechain: true,
    });
    offGraph.syncTopology(offDoc, analyzeTopology(offDoc));
    offGraph.triggerSidechain(1.0, 132);
    expect(
      offCtx.gains.filter((g) =>
        g.gain.events.some((e) => e.method === 'exponentialRampToValueAtTime'),
      ),
    ).toHaveLength(0);
    offGraph.dispose();
  });

  it('schedules deterministic stage gates, risers, chop gates, and sidechains in scheduleOfflineAutomation', () => {
    const mockCtx = new MockAudioContext();
    const dest = mockCtx.createGain();
    const graph = createFxAudioGraph(mockCtx.asBaseAudioContext(), dest, {
      bakeSidechain: true,
    });

    const riser: FilterRiserFxNode = {
      id: 'fx-riser',
      kind: 'fx',
      fxType: 'filterRiser',
      label: 'Riser',
      presetId: 'fx-filter-riser',
      position: { x: 400, y: 120 },
      bypassed: false,
      params: { shape: 'openUp', startHz: 180, endHz: 11000, noiseLift: 0.7 },
    };
    const chop: DriveChopFxNode = {
      id: 'fx-chop',
      kind: 'fx',
      fxType: 'driveChop',
      label: 'Chop',
      presetId: 'fx-drive-chop',
      position: { x: 400, y: 260 },
      bypassed: false,
      params: { grit: 0.5, chop: '8th', mix: 0.5 },
    };

    const doc = makeDoc(
      [
        makeKick('kick', 1),
        makeAcid('acid', 2),
        riser,
        chop,
        makeStage('build', 4),
        makeStage('main', 4),
        makeMaster(),
      ],
      [
        { id: 'e1', source: 'kick', target: 'fx-riser' },
        { id: 'e2', source: 'fx-riser', target: 'build' },
        { id: 'e3', source: 'acid', target: 'fx-chop' },
        { id: 'e4', source: 'fx-chop', target: 'main' },
      ],
      { bpm: 120, activeStageId: 'build', stageOrder: ['build', 'main'] },
    );
    const topology = analyzeTopology(doc);
    graph.syncTopology(doc, topology);

    // At 120 BPM, 1 bar = 2.0s, so build = [0, 8s], main = [8s, 16s]
    graph.scheduleOfflineAutomation(doc, topology, 120, [0, 0.5, 1.0, 8.0, 8.5]);

    // Two Stage gates plus one output gate per FX (riser, chop). Neither FX carries a reverb or
    // echo tail, so every gate switches in the short 8 ms crossfade.
    const destGates = mockCtx.gains.filter((g) => g.connectedTo.has(dest as unknown as MockAudioNode));
    expect(destGates).toHaveLength(4);
    const rampsAt = (value: number) =>
      destGates.filter((g) =>
        g.gain.events.some(
          (e) => e.method === 'linearRampToValueAtTime' && e.value === value && Math.abs(e.time - 8.008) < 1e-6,
        ),
      ).length;
    // MAIN and the chop output open at 8.008s; BUILD and the riser output close at 8.008s.
    expect(rampsAt(1)).toBe(2);
    expect(rampsAt(0)).toBe(2);

    // Filter Riser main LPF sweeps upward across build [0..8s]
    const riserLpf = mockCtx.biquads.find((b) => b.type === 'lowpass');
    expect(riserLpf).toBeDefined();
    expect(
      riserLpf!.frequency.events.filter((e) => e.method === 'exponentialRampToValueAtTime').length,
    ).toBeGreaterThanOrEqual(8);

    // Sidechain triggers scheduled on Acid bus (5 kicks)
    const acidDucker = mockCtx.gains.find(
      (g) =>
        g.gain.events.filter((e) => e.method === 'exponentialRampToValueAtTime').length >= 10,
    );
    expect(acidDucker).toBeDefined();

    graph.dispose();
  });

  it('distinguishes inline rumble dryPass from AUTO SEND dry muting and smooths live updateFxParam calls', () => {
    const rumble: RumbleFxNode = {
      id: 'fx-rumble',
      kind: 'fx',
      fxType: 'rumble',
      label: 'Rumble',
      presetId: 'fx-rumble',
      position: { x: 400, y: 100 },
      bypassed: false,
      params: { subLevel: 0.75, roomSize: 0.6, tone: 0.4, dryPass: true },
    };

    // Inline Rumble (dryPass: true) connects dryGain (gain 1) to stageGate
    const inlineCtx = new MockAudioContext();
    const inlineDest = inlineCtx.createGain();
    const inlineGraph = createFxAudioGraph(inlineCtx.asBaseAudioContext(), inlineDest);
    const inlineDoc = makeDoc(
      [makeKick('kick', 1), rumble, makeStage('main', 16), makeMaster()],
      [
        { id: 'e1', source: 'kick', target: 'fx-rumble' },
        { id: 'e2', source: 'fx-rumble', target: 'main' },
      ],
      { activeStageId: 'main' },
    );
    inlineGraph.syncTopology(inlineDoc, analyzeTopology(inlineDoc));
    // The FX output gate (to the Stage mix) takes both the wet return and the inline dry.
    const inlineOutGates = inlineCtx.gains.filter((g) =>
      g.connectedTo.has(inlineDest as unknown as MockAudioNode),
    );
    const inlineDryConnected = inlineCtx.gains.filter(
      (g) => inlineOutGates.some((out) => g.connectedTo.has(out)) && g.gain.value === 1,
    );
    expect(inlineDryConnected.length).toBeGreaterThanOrEqual(1);
    expect(dryTransfer(inlineGraph.getOrbitInput(1) as unknown as MockAudioNode, inlineDest as unknown as MockAudioNode)).toBeCloseTo(1);

    inlineGraph.updateFxParam(
      'fx-rumble',
      { subLevel: 0.9, roomSize: 0.6, tone: 0.8, dryPass: false },
      132,
      3.0,
    );
    expect(
      inlineCtx.biquads[0].frequency.events.some(
        (e) => e.method === 'setTargetAtTime' && e.time === 3.0 && e.timeConstant === 0.02,
      ),
    ).toBe(true);
    inlineGraph.dispose();

    // AUTO SEND Rumble (Kick -> main AND Kick -> fx-rumble -> main) forces dry gain to 0
    const sendCtx = new MockAudioContext();
    const sendDest = sendCtx.createGain();
    const sendGraph = createFxAudioGraph(sendCtx.asBaseAudioContext(), sendDest);
    const sendDoc = makeDoc(
      [makeKick('kick', 1), rumble, makeStage('main', 16), makeMaster()],
      [
        { id: 'e1', source: 'kick', target: 'main' },
        { id: 'e2', source: 'kick', target: 'fx-rumble' },
        { id: 'e3', source: 'fx-rumble', target: 'main' },
      ],
      { activeStageId: 'main' },
    );
    sendGraph.syncTopology(sendDoc, analyzeTopology(sendDoc));
    const sendRumbleConv = sendCtx.convolvers[0];
    expect(sendRumbleConv).toBeDefined();
    // The source-specific dry feed is muted while its wet convolution remains connected.
    expect(dryTransfer(sendGraph.getOrbitInput(1) as unknown as MockAudioNode, sendDest as unknown as MockAudioNode)).toBeCloseTo(1);
    sendGraph.dispose();
  });

  it('wires and automates every STARTER_RIGS preset end-to-end with StudioAudioController and MasterBus', () => {
    for (const rig of STARTER_RIGS) {
      const mockCtx = new MockAudioContext();
      const master = createMasterBus(
        mockCtx.asBaseAudioContext(),
        mockCtx.destination as unknown as AudioNode,
      );
      const graph = createFxAudioGraph(mockCtx.asBaseAudioContext(), master.input);
      const controller = new StudioAudioController(
        mockCtx.asBaseAudioContext(),
        (orbitNum, orbitOutput) => {
          orbitOutput.connect(graph.getOrbitInput(orbitNum));
        },
        master.input,
      );

      const doc = rig.build();
      const topology = analyzeTopology(doc);
      graph.syncTopology(doc, topology);
      for (const node of doc.nodes) {
        if (node.kind === 'sound') {
          controller.getOrbit(node.orbitId);
        }
      }

      graph.scheduleOfflineAutomation(doc, topology, doc.meta.bpm, [0, 0.45, 0.9]);
      graph.setActiveStageGate(doc.stageOrder[doc.stageOrder.length - 1], 10);
      master.setGain(0.9, 0);

      controller.reset();
      graph.dispose();
      master.disconnect();

      for (const osc of mockCtx.oscillators) {
        expect(osc.stopped).toBe(true);
      }
      for (const src of mockCtx.bufferSources) {
        expect(src.stopped).toBe(true);
      }
    }
  });
});
