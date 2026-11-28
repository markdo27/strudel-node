// SPDX-License-Identifier: AGPL-3.0-or-later

import type { StrudelHap, StrudelPattern } from '@strudel/core';
import { compileStageForLive } from '../compiler/strudel-compiler';
import { compileSoundVoice } from '../compiler/voice-builders';
import type {
  FxNode,
  MasterNode,
  PatchDocument,
  ScaleName,
  SoundNode,
} from '../model/schema';
import { analyzeTopology } from '../model/topology';
import { TECHNO_SAMPLE_BASE_URL, TECHNO_SAMPLE_MAP } from '../presets/sample-manifest';
import { getPresetById } from '../presets/sound-presets';
import { createFxAudioGraph, type FxAudioGraph } from './fx-graph';
import { createMasterBus, type MasterBus, type MasterLevels } from './master-bus';
import { createStageSequencer, type StageSequencer } from './stage-sequencer';
import { StudioAudioController } from './studio-controller';

export interface LiveVisualFrame {
  playing: boolean;
  currentStageId: string;
  pendingStageId: string | null;
  barInStage: number;
  stageBars: number;
  beatInBar: number;
  step16: number;
  stageProgress01: number;
  activeVoicePulses: Record<string, number>;
  masterLevels: { peakL: number; peakR: number; waveform: Float32Array };
}

export interface LiveStudioEngine {
  start(doc: PatchDocument): Promise<void>;
  stop(): void;
  isPlaying(): boolean;
  syncDocument(doc: PatchDocument): void;
  queueStage(stageId: string): void;
  setPlayMode(mode: 'loop' | 'flow'): void;
  previewPreset(
    presetId: string,
    bpm: number,
    rootNote: string,
    scale: ScaleName,
  ): Promise<void>;
  subscribeVisualFrame(cb: (frame: LiveVisualFrame) => void): () => void;
  subscribeError(cb: (message: string) => void): () => void;
  getMasterBus(): MasterBus | null;
  getAudioContext(): AudioContext | null;
  dispose(): void;
}

interface StrudelBundle {
  core: typeof import('@strudel/core');
  mini: typeof import('@strudel/mini');
  tonal: typeof import('@strudel/tonal');
  transpiler: typeof import('@strudel/transpiler');
  webaudio: typeof import('@strudel/webaudio');
}

interface PendingPatternTransition {
  basePattern: StrudelPattern;
  targetPattern: StrudelPattern;
  switchAtCycle: number;
}

const PREVIEW_ORBIT_ID = 9999;
const PATTERN_EDIT_DEBOUNCE_MS = 40;
const PULSE_DECAY_SEC = 0.22;
const SIDECHAIN_DEDUP_SEC = 1e-4;

function clampBpm(bpm: number): number {
  if (!Number.isFinite(bpm)) return 132;
  return Math.min(240, Math.max(40, bpm));
}

function getMasterGainFromDoc(doc: PatchDocument): number {
  const master = doc.nodes.find((n): n is MasterNode => n.kind === 'master');
  if (!master || !Number.isFinite(master.gain)) return 1;
  return Math.min(2, Math.max(0, master.gain));
}

function resolveInitialStageId(doc: PatchDocument): string {
  const validIds = new Set(
    doc.nodes.filter((n) => n.kind === 'stage').map((n) => n.id),
  );
  if (validIds.has(doc.transport.activeStageId)) {
    return doc.transport.activeStageId;
  }
  for (const id of doc.stageOrder) {
    if (validIds.has(id)) return id;
  }
  return Array.from(validIds)[0] ?? doc.transport.activeStageId;
}

function buildRoutingSignature(doc: PatchDocument): string {
  const edgePart = doc.edges
    .map((e) => `${e.source}->${e.target}`)
    .sort()
    .join(';');
  const soundPart = doc.nodes
    .filter((n): n is SoundNode => n.kind === 'sound')
    .map((n) => `${n.id}:${n.soundType}:${n.orbitId}:${n.muted ? 1 : 0}:${n.solo ? 1 : 0}`)
    .sort()
    .join(';');
  const fxPart = doc.nodes
    .filter((n): n is FxNode => n.kind === 'fx')
    .map((n) => `${n.id}:${n.fxType}:${n.bypassed ? 1 : 0}`)
    .sort()
    .join(';');
  const stagePart = doc.stageOrder.join(',');
  return `${doc.meta.autoSidechain ? 1 : 0}|${stagePart}|${soundPart}|${fxPart}|${edgePart}`;
}

function isRigReplaced(prev: PatchDocument | null, next: PatchDocument): boolean {
  if (!prev) return false;
  const prevNodeIds = new Set(
    prev.nodes.filter((n) => n.kind === 'sound' || n.kind === 'fx').map((n) => n.id),
  );
  const nextNodeIds = new Set(
    next.nodes.filter((n) => n.kind === 'sound' || n.kind === 'fx').map((n) => n.id),
  );
  if (prevNodeIds.size === 0 && nextNodeIds.size === 0) {
    return prev.meta.name !== next.meta.name;
  }
  if (prevNodeIds.size > 0 && nextNodeIds.size === 0) {
    return true;
  }
  const hasOverlap = Array.from(nextNodeIds).some((id) => prevNodeIds.has(id));
  return !hasOverlap;
}

function hasActiveDriveChop(doc: PatchDocument): boolean {
  return doc.nodes.some(
    (n) =>
      n.kind === 'fx' &&
      n.fxType === 'driveChop' &&
      !n.bypassed &&
      n.params.chop !== 'off',
  );
}

function createQuantizedTransitionPattern(
  PatternCtor: typeof import('@strudel/core').Pattern,
  basePattern: StrudelPattern,
  targetPattern: StrudelPattern,
  switchAtCycle: number,
): StrudelPattern {
  return new PatternCtor((state) => {
    const begin = state.span.begin.valueOf();
    const end = state.span.end.valueOf();
    if (end <= switchAtCycle) {
      return basePattern.query(state);
    }
    if (begin >= switchAtCycle) {
      return targetPattern.query(state);
    }
    const beforeHaps = basePattern.queryArc(begin, switchAtCycle, state.controls);
    const afterHaps = targetPattern.queryArc(switchAtCycle, end, state.controls);
    return [...beforeHaps, ...afterHaps];
  }) as unknown as StrudelPattern;
}

function emptyMasterLevels(): MasterLevels {
  return {
    peakL: 0,
    peakR: 0,
    waveform: new Float32Array(256),
  };
}

export function createLiveStudioEngine(): LiveStudioEngine {
  let ctx: AudioContext | null = null;
  let masterBus: MasterBus | null = null;
  let fxGraph: FxAudioGraph | null = null;
  let controller: StudioAudioController | null = null;
  let previewGate: GainNode | null = null;

  let strudelPromise: Promise<StrudelBundle> | null = null;
  let audioReadyPromise: Promise<StrudelBundle> | null = null;
  let strudelScopeReady = false;

  let cyclist: InstanceType<typeof import('@strudel/core').Cyclist> | null = null;
  let sequencer: StageSequencer | null = null;
  let currentDoc: PatchDocument | null = null;
  let playing = false;
  let disposed = false;

  let activeRunToken = 0;
  let compileEpoch = 0;
  let pendingDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  let rafId: number | ReturnType<typeof setTimeout> | null = null;
  let rafUsesTimeout = false;

  let lastCommittedCode = '';
  let lastValidPattern: StrudelPattern | null = null;
  let pendingTransition: PendingPatternTransition | null = null;
  let lastFrameAudioTime = -1;
  let chopScheduledUntilSec = 0;

  const scheduledVoiceTriggers = new Map<string, number[]>();
  const activeVoicePulses: Record<string, number> = {};
  let recentSidechainTimes: number[] = [];

  const visualListeners = new Set<(frame: LiveVisualFrame) => void>();
  const errorListeners = new Set<(message: string) => void>();

  const emitError = (message: string): void => {
    const clean = message && message.trim().length > 0 ? message : 'Unknown Strudel audio error';
    for (const cb of errorListeners) {
      try {
        cb(clean);
      } catch {
        // Ignore listener errors
      }
    }
  };

  const emitVisualFrame = (frame: LiveVisualFrame): void => {
    for (const cb of visualListeners) {
      try {
        cb(frame);
      } catch {
        // Ignore listener errors
      }
    }
  };

  const loadStrudelModules = async (): Promise<StrudelBundle> => {
    if (!strudelPromise) {
      strudelPromise = Promise.all([
        import('@strudel/core'),
        import('@strudel/mini'),
        import('@strudel/tonal'),
        import('@strudel/transpiler'),
        import('@strudel/webaudio'),
      ]).then(([core, mini, tonal, transpiler, webaudio]) => ({
        core,
        mini,
        tonal,
        transpiler,
        webaudio,
      }));
    }
    return strudelPromise;
  };

  const ensureAudioReady = async (): Promise<StrudelBundle> => {
    if (audioReadyPromise) {
      const bundle = await audioReadyPromise;
      if (ctx && ctx.state === 'suspended') {
        await ctx.resume();
      }
      return bundle;
    }

    audioReadyPromise = (async () => {
      const bundle = await loadStrudelModules();
      if (disposed) return bundle;

      if (!ctx || ctx.state === 'closed') {
        const AudioCtxCtor =
          globalThis.AudioContext ??
          (globalThis as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (!AudioCtxCtor) {
          throw new Error('WebAudio AudioContext is not available in this environment');
        }
        ctx = new AudioCtxCtor();
      }

      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      if (!masterBus) {
        masterBus = createMasterBus(ctx, ctx.destination);
      }
      if (!fxGraph) {
        fxGraph = createFxAudioGraph(ctx, masterBus.input);
      }
      if (!previewGate) {
        previewGate = ctx.createGain();
        previewGate.gain.value = 1;
        previewGate.connect(masterBus.input);
      }
      if (!controller) {
        controller = new StudioAudioController(ctx, {
          onOrbitCreated: (orbitNum, orbitOutput) => {
            if (orbitNum === PREVIEW_ORBIT_ID) {
              if (previewGate) {
                orbitOutput.connect(previewGate);
              } else if (masterBus) {
                orbitOutput.connect(masterBus.input);
              }
            } else if (fxGraph) {
              orbitOutput.connect(fxGraph.getOrbitInput(orbitNum));
            }
          },
          fallbackDestination: masterBus.input,
        });
      }

      bundle.webaudio.setAudioContext(ctx);
      bundle.webaudio.setSuperdoughAudioController(controller);

      if (typeof bundle.webaudio.initAudio === 'function') {
        try {
          await bundle.webaudio.initAudio();
        } catch {
          // Worklet loading may fail in test environments; built-in Biquad/WebAudio still works
        }
      }

      if (!strudelScopeReady) {
        bundle.mini.miniAllStrings();
        await bundle.core.evalScope(
          bundle.core,
          bundle.mini,
          bundle.tonal,
          bundle.webaudio,
          {
            setcps: () => bundle.core.silence,
            setCps: () => bundle.core.silence,
          },
        );
        await Promise.resolve(bundle.webaudio.registerSynthSounds());
        await Promise.resolve(
          bundle.webaudio.samples(TECHNO_SAMPLE_MAP, TECHNO_SAMPLE_BASE_URL),
        );
        strudelScopeReady = true;
      }

      return bundle;
    })();

    try {
      return await audioReadyPromise;
    } catch (err) {
      audioReadyPromise = null;
      throw err;
    }
  };

  const clearScheduledVisualLoop = (): void => {
    if (rafId === null) return;
    if (rafUsesTimeout) {
      clearTimeout(rafId as ReturnType<typeof setTimeout>);
    } else if (typeof globalThis.cancelAnimationFrame === 'function') {
      globalThis.cancelAnimationFrame(rafId as number);
    }
    rafId = null;
    rafUsesTimeout = false;
  };

  const clearDebounceTimer = (): void => {
    if (pendingDebounceTimer !== null) {
      clearTimeout(pendingDebounceTimer);
      pendingDebounceTimer = null;
    }
  };

  const recordVoiceTriggerTime = (nodeId: string, fireTime: number): void => {
    let list = scheduledVoiceTriggers.get(nodeId);
    if (!list) {
      list = [];
      scheduledVoiceTriggers.set(nodeId, list);
    }
    list.push(fireTime);
    if (list.length > 32) {
      list.splice(0, list.length - 32);
    }
  };

  const wasSidechainRecentlyTriggered = (fireTime: number): boolean => {
    for (let i = 0; i < recentSidechainTimes.length; i++) {
      if (Math.abs(recentSidechainTimes[i] - fireTime) < SIDECHAIN_DEDUP_SEC) {
        return true;
      }
    }
    return false;
  };

  const recordSidechainTime = (fireTime: number): void => {
    recentSidechainTimes.push(fireTime);
    if (recentSidechainTimes.length > 24) {
      const cutoff = (ctx?.currentTime ?? fireTime) - 2;
      recentSidechainTimes = recentSidechainTimes.filter((t) => t >= cutoff);
    }
  };

  const updateVoicePulsesForTime = (nowSec: number, dt: number): void => {
    for (const [nodeId, times] of scheduledVoiceTriggers.entries()) {
      let triggeredNow = false;
      const remaining: number[] = [];
      for (const t of times) {
        if (t <= nowSec + 0.015) {
          triggeredNow = true;
        } else {
          remaining.push(t);
        }
      }
      if (remaining.length === 0) {
        scheduledVoiceTriggers.delete(nodeId);
      } else {
        scheduledVoiceTriggers.set(nodeId, remaining);
      }
      if (triggeredNow) {
        activeVoicePulses[nodeId] = 1.0;
      }
    }

    const decayStep = dt / PULSE_DECAY_SEC;
    for (const nodeId of Object.keys(activeVoicePulses)) {
      const nextVal = activeVoicePulses[nodeId] - decayStep;
      if (nextVal <= 0.001) {
        delete activeVoicePulses[nodeId];
      } else {
        activeVoicePulses[nodeId] = Math.min(1, nextVal);
      }
    }
  };

  const scheduleLiveChopIfNeeded = (doc: PatchDocument, nowSec: number): void => {
    if (!fxGraph || !hasActiveDriveChop(doc)) {
      chopScheduledUntilSec = 0;
      return;
    }

    const safeBpm = clampBpm(doc.meta.bpm);
    const beatSec = 60 / safeBpm;
    const lookaheadHorizon = nowSec + Math.max(0.25, beatSec * 0.75);

    if (chopScheduledUntilSec < nowSec - 0.02) {
      chopScheduledUntilSec = nowSec;
    }

    let guard = 16;
    while (chopScheduledUntilSec < lookaheadHorizon && guard > 0) {
      guard -= 1;
      fxGraph.scheduleChopGate(chopScheduledUntilSec, beatSec, safeBpm);
      chopScheduledUntilSec += beatSec;
    }
  };

  const evaluateStagePattern = async (
    bundle: StrudelBundle,
    doc: PatchDocument,
    stageId: string,
    stageEntryCycle: number,
  ): Promise<{ code: string; pattern: StrudelPattern }> => {
    const plan = compileStageForLive(doc, stageId, stageEntryCycle);
    if (plan.isSilent || plan.code === 'silence') {
      return { code: 'silence', pattern: bundle.core.silence };
    }
    const result = await bundle.core.evaluate(plan.code, bundle.transpiler.transpiler);
    if (!bundle.core.isPattern(result.pattern)) {
      throw new Error('Compiled stage expression did not return a Strudel pattern');
    }
    return { code: plan.code, pattern: result.pattern };
  };

  const commitPatternFromDoc = async (
    doc: PatchDocument,
    stageId: string,
    stageEntryCycle: number,
    quantize: 'beat' | 'instant',
  ): Promise<void> => {
    const epoch = ++compileEpoch;
    let bundle: StrudelBundle;
    try {
      bundle = await loadStrudelModules();
    } catch (err) {
      emitError(err instanceof Error ? err.message : String(err));
      return;
    }

    if (disposed || !playing || epoch !== compileEpoch || !cyclist) {
      return;
    }

    let evaluated: { code: string; pattern: StrudelPattern };
    try {
      evaluated = await evaluateStagePattern(bundle, doc, stageId, stageEntryCycle);
    } catch (err) {
      if (epoch === compileEpoch) {
        emitError(err instanceof Error ? err.message : String(err));
      }
      return;
    }

    if (disposed || !playing || epoch !== compileEpoch || !cyclist) {
      return;
    }

    lastCommittedCode = evaluated.code;

    if (quantize === 'beat' && cyclist.started) {
      const nowCycle = Math.max(0, cyclist.now());
      const switchAtCycle = Math.ceil(nowCycle * 4 + 1e-9) / 4;
      const basePattern =
        pendingTransition && nowCycle < pendingTransition.switchAtCycle
          ? pendingTransition.basePattern
          : pendingTransition && nowCycle >= pendingTransition.switchAtCycle
            ? pendingTransition.targetPattern
            : lastValidPattern ?? bundle.core.silence;

      pendingTransition = {
        basePattern,
        targetPattern: evaluated.pattern,
        switchAtCycle,
      };
      const wrapped = createQuantizedTransitionPattern(
        bundle.core.Pattern,
        basePattern,
        evaluated.pattern,
        switchAtCycle,
      );
      lastValidPattern = evaluated.pattern;
      await cyclist.setPattern(wrapped, false);
    } else {
      pendingTransition = null;
      lastValidPattern = evaluated.pattern;
      await cyclist.setPattern(evaluated.pattern, false);
    }
  };

  const schedulePatternCompile = (doc: PatchDocument): void => {
    if (!playing || !sequencer) return;
    const state = sequencer.getState();
    const previewPlan = compileStageForLive(doc, state.currentStageId, state.stageEntryCycle);
    if (previewPlan.code === lastCommittedCode && pendingDebounceTimer === null) {
      return;
    }

    clearDebounceTimer();
    pendingDebounceTimer = setTimeout(() => {
      pendingDebounceTimer = null;
      if (!playing || disposed || !currentDoc || !sequencer) return;
      const latestState = sequencer.getState();
      void commitPatternFromDoc(
        currentDoc,
        latestState.currentStageId,
        latestState.stageEntryCycle,
        currentDoc.transport.editQuantize,
      );
    }, PATTERN_EDIT_DEBOUNCE_MS);
  };

  const handleHapTrigger = (
    bundle: StrudelBundle,
    hap: StrudelHap,
    deadline: number,
    duration: number,
    cps: number,
    targetTime: number,
  ): void => {
    if (disposed || !playing) return;

    try {
      const maybePromise = bundle.webaudio.webaudioOutput(
        hap,
        deadline,
        duration,
        cps,
        targetTime,
      );
      if (maybePromise && typeof (maybePromise as Promise<unknown>).catch === 'function') {
        (maybePromise as Promise<unknown>).catch((err: unknown) => {
          emitError(err instanceof Error ? err.message : String(err));
        });
      }
    } catch (err) {
      emitError(err instanceof Error ? err.message : String(err));
    }

    const val = hap.value as Record<string, unknown> | undefined;
    const nodeId = val && typeof val._nodeId === 'string' ? val._nodeId : null;
    if (!nodeId) return;

    const fireTime = Number.isFinite(targetTime) ? targetTime : (ctx?.currentTime ?? 0);
    recordVoiceTriggerTime(nodeId, fireTime);

    const doc = currentDoc;
    if (!doc || !doc.meta.autoSidechain || !fxGraph) return;

    const sound = doc.nodes.find((n) => n.id === nodeId);
    if (
      sound &&
      sound.kind === 'sound' &&
      sound.soundType === 'kick' &&
      sound.params.sidechainTrigger
    ) {
      if (!wasSidechainRecentlyTriggered(fireTime)) {
        recordSidechainTime(fireTime);
        fxGraph.triggerSidechain(fireTime, clampBpm(doc.meta.bpm));
      }
    }
  };

  const stepFrame = (): void => {
    if (!playing || disposed || !ctx || !cyclist || !sequencer || !currentDoc || !fxGraph || !masterBus) {
      return;
    }

    const nowSec = Number.isFinite(ctx.currentTime) ? ctx.currentTime : 0;
    const dt =
      lastFrameAudioTime >= 0
        ? Math.max(0, Math.min(0.1, nowSec - lastFrameAudioTime))
        : 0.016;
    lastFrameAudioTime = nowSec;

    const nowCycle = Math.max(0, cyclist.now());
    const tick = sequencer.advanceToCycle(nowCycle, currentDoc);

    if (
      pendingTransition &&
      nowCycle >= pendingTransition.switchAtCycle + 0.05 &&
      cyclist.pattern !== pendingTransition.targetPattern
    ) {
      const target = pendingTransition.targetPattern;
      pendingTransition = null;
      void cyclist.setPattern(target, false);
    }

    if (tick.stageChanged) {
      clearDebounceTimer();
      fxGraph.setActiveStageGate(tick.currentStageId, nowSec);
      fxGraph.updateStageProgress(tick.currentStageId, tick.stageProgress01, nowSec);
      void commitPatternFromDoc(
        currentDoc,
        tick.currentStageId,
        tick.stageEntryCycle,
        'instant',
      );
    } else {
      fxGraph.updateStageProgress(tick.currentStageId, tick.stageProgress01, nowSec);
    }

    scheduleLiveChopIfNeeded(currentDoc, nowSec);
    updateVoicePulsesForTime(nowSec, dt);

    const levels = masterBus.readLevels();
    emitVisualFrame({
      playing: true,
      currentStageId: tick.currentStageId,
      pendingStageId: tick.pendingStageId,
      barInStage: tick.stageBar,
      stageBars: tick.stageBars,
      beatInBar: tick.beatInBar,
      step16: tick.step16,
      stageProgress01: tick.stageProgress01,
      activeVoicePulses: { ...activeVoicePulses },
      masterLevels: levels,
    });
  };

  const scheduleNextFrame = (): void => {
    if (!playing || disposed) return;
    if (typeof globalThis.requestAnimationFrame === 'function') {
      rafUsesTimeout = false;
      rafId = globalThis.requestAnimationFrame(() => {
        rafId = null;
        if (!playing || disposed) return;
        stepFrame();
        scheduleNextFrame();
      });
    } else {
      rafUsesTimeout = true;
      rafId = setTimeout(() => {
        rafId = null;
        if (!playing || disposed) return;
        stepFrame();
        scheduleNextFrame();
      }, 16);
    }
  };

  const stopInternal = (emitStoppedFrame: boolean): void => {
    activeRunToken += 1;
    compileEpoch += 1;
    playing = false;

    clearDebounceTimer();
    clearScheduledVisualLoop();

    if (cyclist) {
      try {
        cyclist.stop();
      } catch {
        // Ignore scheduler stop errors
      }
      cyclist = null;
    }

    if (fxGraph && ctx) {
      fxGraph.setActiveStageGate('__stopped__', ctx.currentTime || 0);
    }

    pendingTransition = null;
    lastValidPattern = null;
    lastCommittedCode = '';
    lastFrameAudioTime = -1;
    chopScheduledUntilSec = 0;
    scheduledVoiceTriggers.clear();
    recentSidechainTimes = [];
    for (const key of Object.keys(activeVoicePulses)) {
      delete activeVoicePulses[key];
    }

    if (emitStoppedFrame) {
      const stageId = sequencer?.getState().currentStageId ?? currentDoc?.transport.activeStageId ?? '';
      const stageNode = currentDoc?.nodes.find(
        (n) => n.kind === 'stage' && n.id === stageId,
      );
      const stageBars =
        stageNode && stageNode.kind === 'stage' ? Math.max(1, stageNode.bars) : 16;

      emitVisualFrame({
        playing: false,
        currentStageId: stageId,
        pendingStageId: null,
        barInStage: 0,
        stageBars,
        beatInBar: 0,
        step16: 0,
        stageProgress01: 0,
        activeVoicePulses: {},
        masterLevels: masterBus ? masterBus.readLevels() : emptyMasterLevels(),
      });
    }
  };

  return {
    async start(doc: PatchDocument): Promise<void> {
      if (disposed) return;
      if (playing) {
        stopInternal(false);
      }

      const runToken = ++activeRunToken;
      currentDoc = doc;

      const bundle = await ensureAudioReady();
      if (disposed || runToken !== activeRunToken || !ctx || !fxGraph || !masterBus) {
        return;
      }

      if (controller) {
        bundle.webaudio.setAudioContext(ctx);
        bundle.webaudio.setSuperdoughAudioController(controller);
      }

      const activeDoc = currentDoc ?? doc;
      const initialStageId = resolveInitialStageId(activeDoc);
      sequencer = createStageSequencer(initialStageId, activeDoc.transport.playMode);

      const topology = analyzeTopology(activeDoc);
      fxGraph.syncTopology(activeDoc, topology);
      // Explicitly lock Stage Gate to sequencer's stage (Task 6 review requirement)
      fxGraph.setActiveStageGate(initialStageId, ctx.currentTime);
      fxGraph.updateStageProgress(initialStageId, 0, ctx.currentTime);
      masterBus.setGain(getMasterGainFromDoc(activeDoc), ctx.currentTime);

      chopScheduledUntilSec = 0;
      scheduleLiveChopIfNeeded(activeDoc, ctx.currentTime);

      let initialPattern = bundle.core.silence;
      let initialCode = 'silence';
      try {
        const evaluated = await evaluateStagePattern(bundle, activeDoc, initialStageId, 0);
        initialPattern = evaluated.pattern;
        initialCode = evaluated.code;
      } catch (err) {
        emitError(err instanceof Error ? err.message : String(err));
      }

      if (disposed || runToken !== activeRunToken) {
        return;
      }

      lastValidPattern = initialPattern;
      lastCommittedCode = initialCode;
      pendingTransition = null;

      const safeBpm = clampBpm(activeDoc.meta.bpm);
      const localCyclist = new bundle.core.Cyclist({
        getTime: () => ctx!.currentTime,
        onTrigger: (hap, deadline, duration, cps, targetTime) => {
          handleHapTrigger(bundle, hap, deadline, duration, cps, targetTime);
        },
        onError: (err) => {
          emitError(err instanceof Error ? err.message : String(err));
        },
      });

      localCyclist.setCps(safeBpm / 60 / 4);
      await localCyclist.setPattern(initialPattern, false);

      if (disposed || runToken !== activeRunToken) {
        localCyclist.stop();
        return;
      }

      cyclist = localCyclist;
      playing = true;
      lastFrameAudioTime = ctx.currentTime;

      await localCyclist.start();

      if (disposed || runToken !== activeRunToken) {
        stopInternal(false);
        return;
      }

      stepFrame();
      scheduleNextFrame();
    },

    stop(): void {
      if (!playing && activeRunToken === 0) return;
      stopInternal(true);
    },

    isPlaying(): boolean {
      return playing;
    },

    syncDocument(doc: PatchDocument): void {
      if (disposed) return;

      const prevDoc = currentDoc;
      currentDoc = doc;

      if (!playing || !ctx || !fxGraph || !masterBus || !sequencer || !cyclist) {
        if (masterBus && ctx) {
          masterBus.setGain(getMasterGainFromDoc(doc), ctx.currentTime);
        }
        return;
      }

      const nowSec = ctx.currentTime;

      // 1. Immediate Master gain update (0ms -> 20ms smooth inside MasterBus)
      masterBus.setGain(getMasterGainFromDoc(doc), nowSec);

      // 2. Immediate BPM update
      const safeBpm = clampBpm(doc.meta.bpm);
      const bpmChanged = prevDoc ? prevDoc.meta.bpm !== doc.meta.bpm : false;
      if (bpmChanged) {
        cyclist.setCps(safeBpm / 60 / 4);
      }

      // 3. Sync PlayMode
      if (sequencer.getState().playMode !== doc.transport.playMode) {
        sequencer.setPlayMode(doc.transport.playMode);
      }

      // 4. Handle full rig replacement vs deleted active stage
      const nowCycle = Math.max(0, cyclist.now());
      let rigReplaced = isRigReplaced(prevDoc, doc);
      if (rigReplaced) {
        const nextStageId = resolveInitialStageId(doc);
        sequencer.queueStageJump(nextStageId, nowCycle, 'instant');
      }

      const tick = sequencer.advanceToCycle(nowCycle, doc);

      // 5. Immediate topology vs FX param sync
      const topologyChanged =
        !prevDoc || buildRoutingSignature(prevDoc) !== buildRoutingSignature(doc);

      if (topologyChanged) {
        fxGraph.syncTopology(doc, analyzeTopology(doc));
        fxGraph.setActiveStageGate(tick.currentStageId, nowSec);
        fxGraph.updateStageProgress(tick.currentStageId, tick.stageProgress01, nowSec);
        chopScheduledUntilSec = 0;
        scheduleLiveChopIfNeeded(doc, nowSec);
      } else {
        const prevById = new Map(prevDoc.nodes.map((n) => [n.id, n]));
        let chopModeOrBpmDirty = bpmChanged;

        for (const node of doc.nodes) {
          if (node.kind !== 'fx') continue;
          const prevNode = prevById.get(node.id);
          const paramsChanged = !prevNode || prevNode.kind !== 'fx' || prevNode.params !== node.params;
          if (paramsChanged || bpmChanged) {
            fxGraph.updateFxParam(node.id, node.params, safeBpm, nowSec);
            if (
              node.fxType === 'driveChop' &&
              (!prevNode ||
                prevNode.kind !== 'fx' ||
                prevNode.fxType !== 'driveChop' ||
                prevNode.params.chop !== node.params.chop)
            ) {
              chopModeOrBpmDirty = true;
            }
          }
        }

        if (tick.stageChanged) {
          fxGraph.setActiveStageGate(tick.currentStageId, nowSec);
          fxGraph.updateStageProgress(tick.currentStageId, tick.stageProgress01, nowSec);
        }

        if (chopModeOrBpmDirty) {
          chopScheduledUntilSec = 0;
          scheduleLiveChopIfNeeded(doc, nowSec);
        }
      }

      // 6. Compile pattern (immediate on stage replacement/deletion, 40ms debounced on edits)
      if (rigReplaced || tick.stageChanged) {
        clearDebounceTimer();
        void commitPatternFromDoc(doc, tick.currentStageId, tick.stageEntryCycle, 'instant');
      } else {
        schedulePatternCompile(doc);
      }
    },

    queueStage(stageId: string): void {
      if (disposed || !currentDoc) return;
      const stageExists = currentDoc.nodes.some(
        (n) => n.kind === 'stage' && n.id === stageId,
      );
      if (!stageExists) return;

      if (!playing || !sequencer || !cyclist) {
        currentDoc = {
          ...currentDoc,
          transport: { ...currentDoc.transport, activeStageId: stageId },
        };
        return;
      }

      const nowCycle = Math.max(0, cyclist.now());
      sequencer.queueStageJump(stageId, nowCycle, currentDoc.transport.stageQuantize);

      if (currentDoc.transport.stageQuantize === 'instant') {
        stepFrame();
      } else {
        const st = sequencer.getState();
        const tick = sequencer.advanceToCycle(nowCycle, currentDoc);
        emitVisualFrame({
          playing: true,
          currentStageId: tick.currentStageId,
          pendingStageId: st.pendingStageId,
          barInStage: tick.stageBar,
          stageBars: tick.stageBars,
          beatInBar: tick.beatInBar,
          step16: tick.step16,
          stageProgress01: tick.stageProgress01,
          activeVoicePulses: { ...activeVoicePulses },
          masterLevels: masterBus ? masterBus.readLevels() : emptyMasterLevels(),
        });
      }
    },

    setPlayMode(mode: 'loop' | 'flow'): void {
      if (disposed) return;
      if (sequencer) {
        sequencer.setPlayMode(mode);
      }
      if (currentDoc) {
        currentDoc = {
          ...currentDoc,
          transport: { ...currentDoc.transport, playMode: mode },
        };
      }
    },

    async previewPreset(
      presetId: string,
      bpm: number,
      rootNote: string,
      scale: ScaleName,
    ): Promise<void> {
      if (disposed) return;
      const preset = getPresetById(presetId);
      if (!preset || preset.kind !== 'sound') {
        return;
      }

      const bundle = await ensureAudioReady();
      if (disposed || !ctx || !masterBus) return;

      if (controller) {
        bundle.webaudio.setAudioContext(ctx);
        bundle.webaudio.setSuperdoughAudioController(controller);
      }

      const safeBpm = clampBpm(bpm);
      const cps = safeBpm / 60 / 4;

      const previewNode: SoundNode = {
        id: '__preview__',
        kind: 'sound',
        soundType: preset.soundType,
        role: preset.role,
        label: preset.name,
        presetId: preset.id,
        orbitId: PREVIEW_ORBIT_ID,
        position: { x: 0, y: 0 },
        expanded: false,
        muted: false,
        solo: false,
        params: structuredClone(preset.params),
      } as SoundNode;

      const voiceCode = compileSoundVoice(
        previewNode,
        {
          name: 'Preset Preview',
          bpm: safeBpm,
          rootNote,
          scale,
          swing: 0,
          autoSidechain: false,
        },
        { stageBars: 4 },
      );

      if (voiceCode === 'silence') {
        return;
      }

      let pattern: StrudelPattern;
      try {
        const res = await bundle.core.evaluate(voiceCode, bundle.transpiler.transpiler);
        if (!bundle.core.isPattern(res.pattern)) {
          return;
        }
        pattern = res.pattern;
      } catch (err) {
        emitError(err instanceof Error ? err.message : String(err));
        return;
      }

      if (disposed || !ctx) return;

      const now = ctx.currentTime;
      const startAt = now + 0.04;

      if (previewGate) {
        const currentGain = previewGate.gain.value;
        previewGate.gain.cancelScheduledValues(now);
        previewGate.gain.setValueAtTime(currentGain, now);
        previewGate.gain.linearRampToValueAtTime(0, now + 0.01);
        previewGate.gain.setValueAtTime(1, startAt - 0.005);
      }

      const haps = pattern
        .queryArc(0, 1, { _cps: cps })
        .filter((h) => h.hasOnset())
        .sort(
          (a, b) =>
            (a.whole?.begin.valueOf() ?? a.part.begin.valueOf()) -
            (b.whole?.begin.valueOf() ?? b.part.begin.valueOf()),
        );

      for (const hap of haps) {
        const onsetCycle = hap.whole?.begin.valueOf() ?? hap.part.begin.valueOf();
        const t = startAt + onsetCycle / cps;
        const hapDurSec = Math.max(0.01, Number(hap.duration) / cps);
        try {
          const maybePromise = bundle.webaudio.webaudioOutput(
            hap,
            Math.max(0, t - ctx.currentTime),
            hapDurSec,
            cps,
            t,
          );
          if (maybePromise && typeof (maybePromise as Promise<unknown>).catch === 'function') {
            (maybePromise as Promise<unknown>).catch(() => undefined);
          }
        } catch {
          // Non-fatal preview error
        }
      }
    },

    subscribeVisualFrame(cb: (frame: LiveVisualFrame) => void): () => void {
      visualListeners.add(cb);
      return () => {
        visualListeners.delete(cb);
      };
    },

    subscribeError(cb: (message: string) => void): () => void {
      errorListeners.add(cb);
      return () => {
        errorListeners.delete(cb);
      };
    },

    getMasterBus(): MasterBus | null {
      return masterBus;
    },

    getAudioContext(): AudioContext | null {
      return ctx;
    },

    dispose(): void {
      if (disposed) return;
      stopInternal(false);
      disposed = true;

      visualListeners.clear();
      errorListeners.clear();

      fxGraph?.dispose();
      fxGraph = null;

      controller?.reset();
      controller = null;

      try {
        previewGate?.disconnect();
      } catch {
        // Ignore already disconnected
      }
      previewGate = null;

      masterBus?.disconnect();
      masterBus = null;

      if (ctx && typeof ctx.close === 'function' && ctx.state !== 'closed') {
        void ctx.close().catch(() => undefined);
      }
      ctx = null;
      sequencer = null;
      currentDoc = null;
      audioReadyPromise = null;
    },
  };
}

export const liveEngine: LiveStudioEngine = createLiveStudioEngine();
