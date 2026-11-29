// SPDX-License-Identifier: AGPL-3.0-or-later

import type { StrudelPattern } from '@strudel/core';
import { compileStageForLive } from '../compiler/strudel-compiler';
import type { PatchDocument, ScaleName } from '../model/schema';
import { analyzeTopology } from '../model/topology';
import { loadStrudelBundle, type StrudelBundle } from './audio-boot';
import { createAudioGraphHost } from './audio-graph-host';
import { assertLiveAudioAvailable } from './audio-session';
import { codeOverrides, withCodeOverride } from './code-override';
import { createContextStateWatcher, type LiveContextState } from './context-state';
import {
  clampBpm,
  emptyMasterLevels,
  errorText,
  getMasterGainFromDoc,
  isRigReplaced,
  PATTERN_EDIT_DEBOUNCE_MS,
  playingFrame,
  resolveInitialStageId,
  stoppedFrame,
} from './engine-helpers';
import { createChopScheduler } from './chop-scheduler';
import { syncGraphToDocument } from './document-sync';
import { createHapTrigger } from './hap-trigger';
import { createListenerSet } from './listener-set';
import type { LiveStudioEngine, LiveStudioEngineOptions, LiveVisualFrame } from './live-engine-types';
import type { MasterBus } from './master-bus';
import { createPresetPreviewer } from './preset-preview';
import { createStagePlanCache } from './stage-plan-cache';
import { createStageSequencer, type StageSequencer } from './stage-sequencer';
import {
  createQuantizedTransitionPattern,
  getUpcomingStageTransition,
  transitionGateTime,
  type PendingPatternTransition,
  type PrearmedStageTransition,
} from './stage-transitions';
import { createTransportClock } from './transport-clock';
import { createVoiceMeters } from './voice-meters';

export type { LiveStudioEngine, LiveStudioEngineOptions, LiveVisualFrame } from './live-engine-types';
export { createQuantizedTransitionPattern } from './stage-transitions';
export { preloadAudioModules } from './audio-boot';

export function createLiveStudioEngine(options: LiveStudioEngineOptions = {}): LiveStudioEngine {
  let cyclist: InstanceType<typeof import('@strudel/core').Cyclist> | null = null;
  let sequencer: StageSequencer | null = null;
  let currentDoc: PatchDocument | null = null;
  let playing = false;
  let disposed = false;

  let activeRunToken = 0;
  let compileEpoch = 0;
  let pendingDebounceTimer: ReturnType<typeof setTimeout> | null = null;

  let lastCommittedCode = '';
  let lastValidPattern: StrudelPattern | null = null;
  let currentActivePattern: StrudelPattern | null = null;
  let pendingTransition: PendingPatternTransition | null = null;
  let prearmedTransition: PrearmedStageTransition | null = null;
  // Pre-arm runs every frame in the lead window: compile each upcoming Stage once per document.
  const compileStageCached = withCodeOverride(createStagePlanCache(), codeOverrides);
  // CODE panel: a part with custom code plays that code instead of its nodes.
  const compileLive = withCodeOverride(compileStageForLive, codeOverrides);
  let prearmEpoch = 0;
  let prearmInFlightKey = '';
  let lastFrameAudioTime = -1;

  const meters = createVoiceMeters();

  const chop = createChopScheduler();
  const visualFrames = createListenerSet<LiveVisualFrame>();
  const errors = createListenerSet<string>();

  const emitError = (message: string): void => {
    errors.emit(message && message.trim().length > 0 ? message : 'Unknown Strudel audio error');
  };
  const contextWatcher = createContextStateWatcher({ shouldRun: () => playing && !disposed,
    onResumeFailed: (why) => emitError(`Audio paused by the browser; press Play to resume (${why})`) });

  const graph = createAudioGraphHost({
    loadModules: options.loadModules ?? loadStrudelBundle,
    contextWatcher,
    isDisposed: () => disposed,
  });
  const hapTrigger = createHapTrigger({
    meters,
    isLive: () => !disposed && playing,
    getContext: () => graph.ctx,
    getDocument: () => currentDoc,
    getFxGraph: () => graph.fxGraph,
    emitError,
  });
  const previewer = createPresetPreviewer({
    host: graph,
    isDisposed: () => disposed,
    songClock: () => (playing && cyclist ? cyclist : null),
    emitError,
  });

  /** setPattern never rejects into the frame loop: failures surface through emitError. */
  const safeSetPattern = async (pattern: StrudelPattern): Promise<boolean> => {
    if (!cyclist) return false;
    try {
      await cyclist.setPattern(pattern, false);
      return true;
    } catch (err) {
      emitError(errorText(err));
      return false;
    }
  };

  const emitVisualFrame = visualFrames.emit;

  const clearDebounceTimer = (): void => {
    if (pendingDebounceTimer !== null) {
      clearTimeout(pendingDebounceTimer);
      pendingDebounceTimer = null;
    }
  };

  const evaluateCode = async (bundle: StrudelBundle, code: string, what: string): Promise<StrudelPattern> => {
    const result = await bundle.core.evaluate(code, bundle.transpiler.transpiler);
    if (!bundle.core.isPattern(result.pattern)) {
      throw new Error(`Compiled ${what} expression did not return a Strudel pattern`);
    }
    return result.pattern;
  };

  const evaluateStagePattern = async (
    bundle: StrudelBundle,
    doc: PatchDocument,
    stageId: string,
    stageEntryCycle: number,
  ): Promise<{ code: string; pattern: StrudelPattern }> => {
    const plan = compileLive(doc, stageId, stageEntryCycle);
    if (plan.isSilent || plan.code === 'silence') {
      return { code: 'silence', pattern: bundle.core.silence };
    }
    return { code: plan.code, pattern: await evaluateCode(bundle, plan.code, 'stage') };
  };

  const clearPrearmedTransition = (): void => {
    prearmEpoch += 1;
    prearmInFlightKey = '';
    prearmedTransition = null;
  };

  const maybeScheduleTransitionGate = (
    prearmed: PrearmedStageTransition,
    doc: PatchDocument,
    nowCycle: number,
    nowSec: number,
  ): void => {
    const { fxGraph } = graph;
    if (prearmed.gateScheduled || !fxGraph || !cyclist) return;
    const bpm = clampBpm(doc.meta.bpm);
    const at = transitionGateTime(prearmed.transitionCycle, bpm, nowCycle, nowSec, cyclist.latency ?? 0.1);
    if (at === null) return;
    fxGraph.setActiveStageGate(prearmed.stageId, at);
    prearmed.gateScheduled = true;
  };

  /** The next Stage was called off (LOOP, or the queue cleared): undo its pre-arm. */
  const cancelPrearm = (nowSec: number): void => {
    if (!sequencer || !cyclist) return;
    const hadPrearmed = prearmedTransition !== null;
    const hadScheduledGate = prearmedTransition?.gateScheduled === true;
    clearPrearmedTransition();
    if (hadScheduledGate && graph.fxGraph) {
      // A gate ramp toward the cancelled next stage is already queued: re-assert the current stage.
      graph.fxGraph.setActiveStageGate(sequencer.getState().currentStageId, nowSec);
    }
    if (hadPrearmed && currentActivePattern && cyclist.pattern !== currentActivePattern) {
      void safeSetPattern(currentActivePattern);
    }
  };

  /** Compiles the upcoming Stage and hands the cyclist a pattern that switches on its downbeat. */
  const armUpcomingStage = async (
    upcoming: { nextStageId: string; transitionCycle: number },
    plan: { code: string; isSilent: boolean },
    epoch: number,
  ): Promise<void> => {
    let bundle: StrudelBundle;
    try {
      bundle = await graph.loadStrudelModules();
    } catch {
      return;
    }

    if (disposed || !playing || epoch !== prearmEpoch || !cyclist || !sequencer || !currentDoc) {
      return;
    }

    let targetPattern: StrudelPattern;
    try {
      targetPattern = plan.isSilent || plan.code === 'silence'
        ? bundle.core.silence
        : await evaluateCode(bundle, plan.code, 'upcoming stage');
    } catch (err) {
      if (epoch === prearmEpoch) {
        emitError(errorText(err));
      }
      return;
    }

    if (disposed || !playing || epoch !== prearmEpoch || !cyclist || !graph.ctx || !currentDoc || !sequencer) {
      return;
    }

    const basePattern = currentActivePattern ?? lastValidPattern ?? bundle.core.silence;
    const nextPrearmed: PrearmedStageTransition = {
      stageId: upcoming.nextStageId,
      transitionCycle: upcoming.transitionCycle,
      code: plan.code,
      basePattern,
      targetPattern,
      gateScheduled: false,
    };
    prearmedTransition = nextPrearmed;

    const wrapped = createQuantizedTransitionPattern(
      bundle.core.Pattern,
      basePattern,
      targetPattern,
      upcoming.transitionCycle,
    );
    pendingTransition = null;
    if (!(await safeSetPattern(wrapped))) {
      return;
    }

    const audio = graph.ctx;
    if (disposed || !playing || epoch !== prearmEpoch || !audio || !currentDoc || !cyclist) {
      return;
    }
    const latestNowCycle = Math.max(0, cyclist.now());
    const latestNowSec = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
    maybeScheduleTransitionGate(nextPrearmed, currentDoc, latestNowCycle, latestNowSec);
  };

  const prearmTransitionIfNeeded = (
    doc: PatchDocument,
    nowCycle: number,
    nowSec: number,
  ): void => {
    if (!playing || disposed || !sequencer || !cyclist) return;

    const upcoming = getUpcomingStageTransition(sequencer, doc);
    if (!upcoming) {
      cancelPrearm(nowSec);
      return;
    }

    const cps = clampBpm(doc.meta.bpm) / 60 / 4;
    const leadCycles = Math.max(1.0, cps * 1.5);
    const remainingCycles = upcoming.transitionCycle - nowCycle;
    if (remainingCycles > leadCycles) {
      return;
    }

    const plan = compileStageCached(doc, upcoming.nextStageId, upcoming.transitionCycle);
    const key = `${upcoming.nextStageId}|${upcoming.transitionCycle}|${plan.code}`;

    if (
      prearmedTransition &&
      prearmedTransition.stageId === upcoming.nextStageId &&
      Math.abs(prearmedTransition.transitionCycle - upcoming.transitionCycle) < 1e-6 &&
      prearmedTransition.code === plan.code
    ) {
      maybeScheduleTransitionGate(prearmedTransition, doc, nowCycle, nowSec);
      return;
    }

    if (prearmInFlightKey === key) {
      return;
    }

    if (prearmedTransition?.gateScheduled && graph.fxGraph) {
      // The old pre-arm already queued a gate ramp that no longer matches: undo it before re-arming.
      graph.fxGraph.setActiveStageGate(sequencer.getState().currentStageId, nowSec);
      prearmedTransition.gateScheduled = false;
    }

    const epoch = ++prearmEpoch;
    prearmInFlightKey = key;
    void armUpcomingStage(upcoming, plan, epoch);
  };

  /** A beat-quantized edit: the new pattern takes over on the next beat. */
  const commitOnBeat = async (bundle: StrudelBundle, pattern: StrudelPattern, nowCycle: number): Promise<void> => {
    const switchAtCycle = Math.ceil(nowCycle * 4 + 1e-9) / 4;
    const basePattern =
      pendingTransition && nowCycle < pendingTransition.switchAtCycle
        ? pendingTransition.basePattern
        : pendingTransition && nowCycle >= pendingTransition.switchAtCycle
          ? pendingTransition.targetPattern
          : lastValidPattern ?? bundle.core.silence;

    if (prearmedTransition && switchAtCycle >= prearmedTransition.transitionCycle - 1e-9) {
      // The edit would only land once the next stage starts: keep the pre-armed downbeat intact
      // and remember the edit so a cancelled transition (LOOP) restores it.
      prearmedTransition.basePattern = pattern;
      lastValidPattern = pattern;
      return;
    }

    if (prearmedTransition && switchAtCycle < prearmedTransition.transitionCycle) {
      prearmedTransition.basePattern = pattern;
      const beatWrappedBase = createQuantizedTransitionPattern(bundle.core.Pattern, basePattern, pattern, switchAtCycle);
      const fullWrapped = createQuantizedTransitionPattern(
        bundle.core.Pattern,
        beatWrappedBase,
        prearmedTransition.targetPattern,
        prearmedTransition.transitionCycle,
      );
      lastValidPattern = pattern;
      await safeSetPattern(fullWrapped);
      return;
    }

    pendingTransition = { basePattern, targetPattern: pattern, switchAtCycle };
    const wrapped = createQuantizedTransitionPattern(bundle.core.Pattern, basePattern, pattern, switchAtCycle);
    lastValidPattern = pattern;
    await safeSetPattern(wrapped);
  };

  /** An instant edit: the new pattern plays now, up to a pre-armed Stage change if there is one. */
  const commitNow = async (bundle: StrudelBundle, pattern: StrudelPattern): Promise<void> => {
    pendingTransition = null;
    lastValidPattern = pattern;
    if (prearmedTransition && cyclist && Math.max(0, cyclist.now()) < prearmedTransition.transitionCycle) {
      prearmedTransition.basePattern = pattern;
      const wrapped = createQuantizedTransitionPattern(
        bundle.core.Pattern,
        pattern,
        prearmedTransition.targetPattern,
        prearmedTransition.transitionCycle,
      );
      await safeSetPattern(wrapped);
    } else {
      await safeSetPattern(pattern);
    }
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
      bundle = await graph.loadStrudelModules();
    } catch (err) {
      emitError(errorText(err));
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
        emitError(errorText(err));
      }
      return;
    }

    if (disposed || !playing || epoch !== compileEpoch || !cyclist) {
      return;
    }

    lastCommittedCode = evaluated.code;
    currentActivePattern = evaluated.pattern;

    if (quantize === 'beat' && cyclist.started) {
      await commitOnBeat(bundle, evaluated.pattern, Math.max(0, cyclist.now()));
    } else {
      await commitNow(bundle, evaluated.pattern);
    }
  };

  const schedulePatternCompile = (doc: PatchDocument): void => {
    if (!playing || !sequencer) return;
    const state = sequencer.getState();
    const previewPlan = compileLive(doc, state.currentStageId, state.stageEntryCycle);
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
  const unsubscribeCodeOverrides = codeOverrides.subscribe(() => {
    if (currentDoc) schedulePatternCompile(currentDoc);
  });

  /** The Stage changed on this tick: promote the pre-armed pattern, or compile the new Stage now. */
  const enterStage = (tick: ReturnType<StageSequencer['advanceToCycle']>, doc: PatchDocument, nowSec: number): void => {
    const { fxGraph } = graph;
    if (!fxGraph) return;
    clearDebounceTimer();
    const promoted = prearmedTransition;
    const matchedPrearmed =
      promoted !== null &&
      promoted.stageId === tick.currentStageId &&
      Math.abs(promoted.transitionCycle - tick.stageEntryCycle) < 1e-6;

    if (!matchedPrearmed || !promoted) {
      clearPrearmedTransition();
      fxGraph.setActiveStageGate(tick.currentStageId, nowSec);
      fxGraph.updateStageProgress(tick.currentStageId, tick.stageProgress01, nowSec);
      void commitPatternFromDoc(doc, tick.currentStageId, tick.stageEntryCycle, 'instant');
      return;
    }

    clearPrearmedTransition();
    currentActivePattern = promoted.targetPattern;
    lastValidPattern = promoted.targetPattern;
    lastCommittedCode = promoted.code;
    pendingTransition = {
      basePattern: promoted.basePattern,
      targetPattern: promoted.targetPattern,
      switchAtCycle: promoted.transitionCycle,
    };
    if (!promoted.gateScheduled) {
      fxGraph.setActiveStageGate(tick.currentStageId, nowSec);
    }
    fxGraph.updateStageProgress(tick.currentStageId, tick.stageProgress01, nowSec);

    const expectedCode = compileStageCached(doc, tick.currentStageId, tick.stageEntryCycle).code;
    if (expectedCode !== promoted.code) {
      void commitPatternFromDoc(doc, tick.currentStageId, tick.stageEntryCycle, 'instant');
    }
  };

  /**
   * The audio step: advance the Stage sequencer to the AudioContext clock and apply Stage
   * changes, gates, pre-arming and the chop. The transport clock's interval drives it, so it
   * keeps running in a background tab. Idempotent: the visual step calls it for a fresh tick.
   */
  const stepAudio = (): ReturnType<StageSequencer['advanceToCycle']> | null => {
    const { ctx, fxGraph } = graph;
    if (!playing || disposed || !ctx || !cyclist || !sequencer || !currentDoc || !fxGraph || !graph.masterBus) {
      return null;
    }

    const nowSec = Number.isFinite(ctx.currentTime) ? ctx.currentTime : 0;
    const nowCycle = Math.max(0, cyclist.now());
    const tick = sequencer.advanceToCycle(nowCycle, currentDoc);

    if (
      pendingTransition &&
      nowCycle >= pendingTransition.switchAtCycle + 0.05 &&
      cyclist.pattern !== pendingTransition.targetPattern
    ) {
      const target = pendingTransition.targetPattern;
      pendingTransition = null;
      void safeSetPattern(target);
    }

    if (tick.stageChanged) {
      enterStage(tick, currentDoc, nowSec);
    } else {
      fxGraph.updateStageProgress(tick.currentStageId, tick.stageProgress01, nowSec);
    }

    prearmTransitionIfNeeded(currentDoc, nowCycle, nowSec);
    chop.schedule(fxGraph, currentDoc, nowSec);
    return tick;
  };

  /** The visual step (requestAnimationFrame): meters and one frame for the UI. */
  const stepVisual = (): void => {
    const tick = stepAudio();
    const { ctx, masterBus } = graph;
    if (!tick || !ctx || !masterBus) return;
    const nowSec = Number.isFinite(ctx.currentTime) ? ctx.currentTime : 0;
    const dt = lastFrameAudioTime >= 0 ? Math.max(0, Math.min(0.1, nowSec - lastFrameAudioTime)) : 0.016;
    lastFrameAudioTime = nowSec;
    meters.update(nowSec, dt);
    emitVisualFrame(playingFrame(tick, meters, masterBus.readLevels(), graph.fxGraph?.readSoundLevels(dt) ?? {}));
  };

  const clock = createTransportClock({ onAudioTick: () => void stepAudio(), onVisualFrame: stepVisual });

  const stopInternal = (emitStoppedFrame: boolean): void => {
    activeRunToken += 1;
    compileEpoch += 1;
    playing = false;

    clearDebounceTimer();
    clock.stop();

    if (cyclist) {
      try {
        cyclist.stop();
      } catch {
        // Ignore scheduler stop errors
      }
      cyclist = null;
    }

    if (graph.fxGraph && graph.ctx) {
      graph.fxGraph.setActiveStageGate('__stopped__', graph.ctx.currentTime || 0);
    }

    clearPrearmedTransition();
    pendingTransition = null;
    lastValidPattern = null;
    currentActivePattern = null;
    lastCommittedCode = '';
    lastFrameAudioTime = -1;
    chop.reset();
    meters.clear();
    graph.fxGraph?.resetSoundLevels();
    hapTrigger.reset();

    if (emitStoppedFrame) {
      const stageId = sequencer?.getState().currentStageId ?? currentDoc?.transport.activeStageId ?? '';
      const levels = graph.masterBus ? graph.masterBus.readLevels() : emptyMasterLevels();
      emitVisualFrame(stoppedFrame(currentDoc, stageId, levels));
    }
  };

  /** Locks the FX graph, gates, master gain and chop to the Stage the run starts on. */
  const primeGraphForRun = (doc: PatchDocument, initialStageId: string): void => {
    const { ctx, fxGraph, masterBus } = graph;
    if (!ctx || !fxGraph || !masterBus) return;
    fxGraph.syncTopology(doc, analyzeTopology(doc));
    // Explicitly lock Stage Gate to sequencer's stage (Task 6 review requirement)
    fxGraph.setActiveStageGate(initialStageId, ctx.currentTime);
    fxGraph.updateStageProgress(initialStageId, 0, ctx.currentTime);
    masterBus.setGain(getMasterGainFromDoc(doc), ctx.currentTime);
    chop.restart(fxGraph, doc, ctx.currentTime);
  };

  const createCyclist = (bundle: StrudelBundle): InstanceType<typeof import('@strudel/core').Cyclist> =>
    new bundle.core.Cyclist({
      getTime: () => graph.ctx!.currentTime,
      onTrigger: (hap, deadline, duration, cps, targetTime) => {
        hapTrigger.trigger(bundle, hap, deadline, duration, cps, targetTime);
      },
      onError: (err) => {
        emitError(errorText(err));
      },
    });

  /** Mix, FX and topology edits while playing. Returns the tick after any rig replacement. */
  const applyDocumentEdits = (prevDoc: PatchDocument | null, doc: PatchDocument, nowSec: number) => {
    const { fxGraph, masterBus } = graph;
    if (!fxGraph || !masterBus || !sequencer || !cyclist) return null;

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
    const rigReplaced = isRigReplaced(prevDoc, doc);
    if (rigReplaced) {
      sequencer.queueStageJump(resolveInitialStageId(doc), nowCycle, 'instant');
    }

    const tick = sequencer.advanceToCycle(nowCycle, doc);

    // 5. Immediate topology vs FX param sync
    syncGraphToDocument(fxGraph, chop, { prevDoc, doc, tick, bpm: safeBpm, bpmChanged, nowSec });
    return { tick, rigReplaced, nowCycle };
  };

  return {
    async start(doc: PatchDocument): Promise<void> {
      if (disposed) return;
      assertLiveAudioAvailable();
      // No await before this line: the context must be created inside the user's gesture.
      const resumed = graph.openContextInGesture();
      if (playing) {
        stopInternal(false);
      }

      const runToken = ++activeRunToken;
      currentDoc = doc;

      const bundle = await graph.ensureAudioReady(resumed);
      assertLiveAudioAvailable();
      const { ctx } = graph;
      if (disposed || runToken !== activeRunToken || !ctx || !graph.fxGraph || !graph.masterBus) {
        return;
      }
      graph.bindSuperdough(bundle);

      const activeDoc = currentDoc ?? doc;
      const initialStageId = resolveInitialStageId(activeDoc);
      sequencer = createStageSequencer(initialStageId, activeDoc.transport.playMode);
      primeGraphForRun(activeDoc, initialStageId);

      let initialPattern = bundle.core.silence;
      let initialCode = 'silence';
      try {
        const evaluated = await evaluateStagePattern(bundle, activeDoc, initialStageId, 0);
        initialPattern = evaluated.pattern;
        initialCode = evaluated.code;
      } catch (err) {
        emitError(errorText(err));
      }

      if (disposed || runToken !== activeRunToken) {
        return;
      }

      lastValidPattern = initialPattern;
      currentActivePattern = initialPattern;
      lastCommittedCode = initialCode;
      pendingTransition = null;
      clearPrearmedTransition();

      const localCyclist = createCyclist(bundle);
      localCyclist.setCps(clampBpm(activeDoc.meta.bpm) / 60 / 4);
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

      stepVisual();
      clock.start();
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

      const { ctx, masterBus } = graph;
      if (!playing || !ctx || !graph.fxGraph || !masterBus || !sequencer || !cyclist) {
        if (masterBus && ctx) {
          masterBus.setGain(getMasterGainFromDoc(doc), ctx.currentTime);
        }
        return;
      }

      const nowSec = ctx.currentTime;
      const edits = applyDocumentEdits(prevDoc, doc, nowSec);
      if (!edits) return;
      const { tick, rigReplaced, nowCycle } = edits;

      // 6. Compile pattern (immediate on stage replacement/deletion, 40ms debounced on edits)
      if (rigReplaced || tick.stageChanged) {
        clearDebounceTimer();
        clearPrearmedTransition();
        void commitPatternFromDoc(doc, tick.currentStageId, tick.stageEntryCycle, 'instant');
        emitVisualFrame(playingFrame(tick, meters, masterBus.readLevels(), graph.fxGraph.soundLevels));
      } else {
        schedulePatternCompile(doc);
      }

      prearmTransitionIfNeeded(doc, nowCycle, nowSec);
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
      stepVisual();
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
      if (playing && currentDoc && graph.ctx && cyclist) {
        const nowCycle = Math.max(0, cyclist.now());
        prearmTransitionIfNeeded(currentDoc, nowCycle, graph.ctx.currentTime);
      }
    },

    previewPreset(presetId: string, bpm: number, rootNote: string, scale: ScaleName): Promise<void> {
      return previewer.preview(presetId, bpm, rootNote, scale);
    },

    stopPreview(): void {
      previewer.stop();
    },

    subscribeVisualFrame(cb: (frame: LiveVisualFrame) => void): () => void {
      return visualFrames.subscribe(cb);
    },

    subscribeError(cb: (message: string) => void): () => void {
      return errors.subscribe(cb);
    },

    subscribeContextState(cb: (state: LiveContextState) => void): () => void {
      return contextWatcher.subscribe(cb);
    },

    getMasterBus(): MasterBus | null {
      return graph.masterBus;
    },

    getAudioContext(): AudioContext | null {
      return graph.ctx;
    },

    getVoiceLevels(): Readonly<Record<string, number>> {
      return graph.fxGraph?.soundLevels ?? {};
    },

    dispose(): void {
      if (disposed) return;
      stopInternal(false);
      disposed = true;
      previewer.cancelNotes();

      visualFrames.clear();
      errors.clear();
      contextWatcher.dispose();
      unsubscribeCodeOverrides();

      graph.dispose();
      sequencer = null;
      currentDoc = null;
    },
  };
}

export const liveEngine: LiveStudioEngine = createLiveStudioEngine();
