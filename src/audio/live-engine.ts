// SPDX-License-Identifier: AGPL-3.0-or-later

import type { StrudelHap, StrudelPattern } from '@strudel/core';
import { compileStageForLive } from '../compiler/strudel-compiler';
import { compileSoundVoice } from '../compiler/voice-builders';
import type {
  MasterNode,
  PatchDocument,
  ScaleName,
  SoundNode,
} from '../model/schema';
import { analyzeTopology } from '../model/topology';
import { TECHNO_SAMPLE_BASE_URL, TECHNO_SAMPLE_MAP } from '../presets/sample-manifest';
import { getPresetById } from '../presets/sound-presets';
import { createAudioContextNow, loadStrudelBundle, type StrudelBundle } from './audio-boot';
import { codeOverrides, withCodeOverride } from './code-override';
import { alignPreviewToSong, MIN_PREVIEW_LEAD_SEC, previewState, scheduleAhead } from './preview-state';
import { assertLiveAudioAvailable } from './audio-session';
import { createContextStateWatcher, type LiveContextState } from './context-state';
import { createFxAudioGraph, type FxAudioGraph } from './fx-graph';
import { buildRoutingSignature, mixStateChanged } from './routing-signature';
import { createStagePlanCache } from './stage-plan-cache';
import { createMasterBus, type MasterBus, type MasterLevels } from './master-bus';
import { createStageSequencer, type StageSequencer } from './stage-sequencer';
import { StudioAudioController } from './studio-controller';
import { createTransportClock } from './transport-clock';
import { createSoundTypeLookup, createVoiceMeters, hitLevel01 } from './voice-meters';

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
  /** Per-sound peak meter (0..1, decaying), from scheduled hit gain x velocity. A copy per frame. */
  levels?: Record<string, number>;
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
  /** Stops a preset preview: notes still to come are dropped and the preview fades out. */
  stopPreview(): void;
  subscribeVisualFrame(cb: (frame: LiveVisualFrame) => void): () => void;
  subscribeError(cb: (message: string) => void): () => void;
  /** AudioContext state; a suspended or interrupted context is resumed while playing. */
  subscribeContextState(cb: (state: LiveContextState) => void): () => void;
  getMasterBus(): MasterBus | null;
  getAudioContext(): AudioContext | null;
  /** Live per-sound peak levels (0..1, decaying). The same object every call: read, do not keep. */
  getVoiceLevels(): Readonly<Record<string, number>>;
  dispose(): void;
}

export { preloadAudioModules } from './audio-boot';

export interface LiveStudioEngineOptions {
  /** Where the Strudel modules come from. Tests pass a gated loader. */
  loadModules?: () => Promise<StrudelBundle>;
}

interface PendingPatternTransition {
  basePattern: StrudelPattern;
  targetPattern: StrudelPattern;
  switchAtCycle: number;
}

interface PrearmedStageTransition {
  stageId: string;
  transitionCycle: number;
  code: string;
  basePattern: StrudelPattern;
  targetPattern: StrudelPattern;
  gateScheduled: boolean;
}

const PREVIEW_ORBIT_ID = 9999;
const PATTERN_EDIT_DEBOUNCE_MS = 40;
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

function isRigReplaced(prev: PatchDocument | null, next: PatchDocument): boolean {
  if (!prev) return false;
  const prevSoundIds = new Set(
    prev.nodes.filter((n) => n.kind === 'sound').map((n) => n.id),
  );
  const nextSoundIds = new Set(
    next.nodes.filter((n) => n.kind === 'sound').map((n) => n.id),
  );
  if (prevSoundIds.size === 0 && nextSoundIds.size === 0) {
    return prev.meta.name !== next.meta.name;
  }
  if (prevSoundIds.size > 0 && nextSoundIds.size === 0) {
    return true;
  }
  if (prevSoundIds.size === 0 && nextSoundIds.size > 0) {
    return prev.meta.name !== next.meta.name;
  }
  const hasOverlap = Array.from(nextSoundIds).some((id) => prevSoundIds.has(id));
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

export function createQuantizedTransitionPattern(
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

function getUpcomingStageTransition(
  sequencer: StageSequencer,
  doc: PatchDocument,
): { nextStageId: string; transitionCycle: number } | null {
  const st = sequencer.getState();
  const stageById = new Map(
    doc.nodes
      .filter((n): n is Extract<PatchDocument['nodes'][number], { kind: 'stage' }> => n.kind === 'stage')
      .map((n) => [n.id, n]),
  );

  if (st.pendingStageId !== null && st.pendingAtCycle !== null && stageById.has(st.pendingStageId)) {
    return {
      nextStageId: st.pendingStageId,
      transitionCycle: st.pendingAtCycle,
    };
  }

  if (st.playMode !== 'flow') {
    return null;
  }

  const orderedStageIds: string[] = [];
  const seen = new Set<string>();
  for (const id of doc.stageOrder) {
    if (stageById.has(id) && !seen.has(id)) {
      orderedStageIds.push(id);
      seen.add(id);
    }
  }
  for (const id of stageById.keys()) {
    if (!seen.has(id)) {
      orderedStageIds.push(id);
      seen.add(id);
    }
  }
  if (orderedStageIds.length === 0) {
    return null;
  }

  const currentStage = stageById.get(st.currentStageId);
  const currentBars =
    currentStage && Number.isFinite(currentStage.bars)
      ? Math.max(1, Math.floor(currentStage.bars))
      : 1;
  const idx = orderedStageIds.indexOf(st.currentStageId);
  const nextIdx = idx >= 0 ? (idx + 1) % orderedStageIds.length : 0;

  return {
    nextStageId: orderedStageIds[nextIdx],
    transitionCycle: st.stageEntryCycle + currentBars,
  };
}

function emptyMasterLevels(): MasterLevels {
  return {
    peakL: 0,
    peakR: 0,
    waveform: new Float32Array(256),
  };
}

export function createLiveStudioEngine(options: LiveStudioEngineOptions = {}): LiveStudioEngine {
  const loadModules = options.loadModules ?? loadStrudelBundle;
  let ctx: AudioContext | null = null;
  let masterBus: MasterBus | null = null;
  let fxGraph: FxAudioGraph | null = null;
  let controller: StudioAudioController | null = null;
  let previewGate: GainNode | null = null;
  let previewRun = 0;
  let cancelPreviewNotes: () => void = () => undefined;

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
  let chopScheduledUntilSec = 0;

  const meters = createVoiceMeters();
  const soundTypeOf = createSoundTypeLookup();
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
  const contextWatcher = createContextStateWatcher({ shouldRun: () => playing && !disposed,
    onResumeFailed: (why) => emitError(`Audio paused by the browser; press Play to resume (${why})`) });

  /** setPattern never rejects into the frame loop: failures surface through emitError. */
  const safeSetPattern = async (pattern: StrudelPattern): Promise<boolean> => {
    if (!cyclist) return false;
    try {
      await cyclist.setPattern(pattern, false);
      return true;
    } catch (err) {
      emitError(err instanceof Error ? err.message : String(err));
      return false;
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

  /** Cached module load. A failure is dropped so the next Play retries instead of failing forever. */
  const loadStrudelModules = (): Promise<StrudelBundle> => {
    if (strudelPromise) return strudelPromise;
    const pending = loadModules();
    strudelPromise = pending;
    pending.catch(() => {
      if (strudelPromise === pending) strudelPromise = null;
    });
    return pending;
  };

  /** Drops every node tied to the current AudioContext (on dispose, or before a fresh context). */
  const releaseAudioGraph = (): void => {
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
  };

  /**
   * Runs synchronously at the very start of start()/previewPreset(), still inside the
   * user's click or keypress, so Safari and Chrome treat the context as user-started.
   * Returns the pending resume(); callers await it later together with the modules.
   */
  const openContextInGesture = (): Promise<void> => {
    if (!ctx || ctx.state === 'closed') {
      releaseAudioGraph();
      audioReadyPromise = null;
      ctx = createAudioContextNow();
      contextWatcher.attach(ctx);
    }
    return ctx.state === 'running' ? Promise.resolve() : ctx.resume();
  };

  /** Builds the master bus, FX graph and Strudel scope on the gesture-created context. */
  const prepareAudioGraph = async (): Promise<StrudelBundle> => {
    const bundle = await loadStrudelModules();
    assertLiveAudioAvailable();
    const audio = ctx;
    if (disposed || !audio) return bundle;

    if (!masterBus) {
      masterBus = createMasterBus(audio, audio.destination);
    }
    if (!fxGraph) {
      fxGraph = createFxAudioGraph(audio, masterBus.input);
    }
    if (!previewGate) {
      previewGate = audio.createGain();
      previewGate.gain.value = 1;
      previewGate.connect(masterBus.input);
    }
    if (!controller) {
      controller = new StudioAudioController(audio, {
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

    assertLiveAudioAvailable();
    bundle.webaudio.setAudioContext(audio);
    bundle.webaudio.setSuperdoughAudioController(controller);

    if (typeof bundle.webaudio.initAudio === 'function') {
      try {
        await bundle.webaudio.initAudio();
      } catch {
        // Worklet loading may fail in test environments; built-in Biquad/WebAudio still works
      }
    }
    assertLiveAudioAvailable();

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
  };

  /** Waits for the gesture's resume() and the (cached) graph set-up. A failed set-up retries next time. */
  const ensureAudioReady = async (resumed: Promise<void>): Promise<StrudelBundle> => {
    if (!audioReadyPromise) {
      const pending = prepareAudioGraph();
      audioReadyPromise = pending;
      pending.catch(() => {
        if (audioReadyPromise === pending) audioReadyPromise = null;
      });
    }
    const [bundle] = await Promise.all([audioReadyPromise, resumed]);
    return bundle;
  };

  const clearDebounceTimer = (): void => {
    if (pendingDebounceTimer !== null) {
      clearTimeout(pendingDebounceTimer);
      pendingDebounceTimer = null;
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
    const plan = compileLive(doc, stageId, stageEntryCycle);
    if (plan.isSilent || plan.code === 'silence') {
      return { code: 'silence', pattern: bundle.core.silence };
    }
    const result = await bundle.core.evaluate(plan.code, bundle.transpiler.transpiler);
    if (!bundle.core.isPattern(result.pattern)) {
      throw new Error('Compiled stage expression did not return a Strudel pattern');
    }
    return { code: plan.code, pattern: result.pattern };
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
    if (prearmed.gateScheduled || !fxGraph || !cyclist) return;
    const cps = clampBpm(doc.meta.bpm) / 60 / 4;
    const remainingCycles = prearmed.transitionCycle - nowCycle;
    const remainingSec = remainingCycles / cps;
    if (remainingSec <= 0.25) {
      const latencyOffset = Math.max(0, (cyclist.latency ?? 0.1) - 0.05);
      const transitionAudioTime = Math.max(
        nowSec,
        nowSec + Math.max(0, remainingSec) + latencyOffset - 0.004,
      );
      fxGraph.setActiveStageGate(prearmed.stageId, transitionAudioTime);
      prearmed.gateScheduled = true;
    }
  };

  const prearmTransitionIfNeeded = (
    doc: PatchDocument,
    nowCycle: number,
    nowSec: number,
  ): void => {
    if (!playing || disposed || !sequencer || !cyclist) return;

    const upcoming = getUpcomingStageTransition(sequencer, doc);
    if (!upcoming) {
      const hadPrearmed = prearmedTransition !== null;
      const hadScheduledGate = prearmedTransition?.gateScheduled === true;
      clearPrearmedTransition();
      if (hadScheduledGate && fxGraph) {
        // A gate ramp toward the cancelled next stage is already queued: re-assert the current stage.
        fxGraph.setActiveStageGate(sequencer.getState().currentStageId, nowSec);
      }
      if (hadPrearmed && currentActivePattern && cyclist.pattern !== currentActivePattern) {
        void safeSetPattern(currentActivePattern);
      }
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

    if (prearmedTransition?.gateScheduled && fxGraph) {
      // The old pre-arm already queued a gate ramp that no longer matches: undo it before re-arming.
      fxGraph.setActiveStageGate(sequencer.getState().currentStageId, nowSec);
      prearmedTransition.gateScheduled = false;
    }

    const epoch = ++prearmEpoch;
    prearmInFlightKey = key;

    void (async () => {
      let bundle: StrudelBundle;
      try {
        bundle = await loadStrudelModules();
      } catch {
        return;
      }

      if (disposed || !playing || epoch !== prearmEpoch || !cyclist || !sequencer || !currentDoc) {
        return;
      }

      let targetPattern: StrudelPattern;
      try {
        if (plan.isSilent || plan.code === 'silence') {
          targetPattern = bundle.core.silence;
        } else {
          const res = await bundle.core.evaluate(plan.code, bundle.transpiler.transpiler);
          if (!bundle.core.isPattern(res.pattern)) {
            throw new Error('Compiled upcoming stage expression did not return a Strudel pattern');
          }
          targetPattern = res.pattern;
        }
      } catch (err) {
        if (epoch === prearmEpoch) {
          emitError(err instanceof Error ? err.message : String(err));
        }
        return;
      }

      if (
        disposed ||
        !playing ||
        epoch !== prearmEpoch ||
        !cyclist ||
        !ctx ||
        !currentDoc ||
        !sequencer
      ) {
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

      if (disposed || !playing || epoch !== prearmEpoch || !ctx || !currentDoc) {
        return;
      }
      const latestNowCycle = Math.max(0, cyclist.now());
      const latestNowSec = Number.isFinite(ctx.currentTime) ? ctx.currentTime : 0;
      maybeScheduleTransitionGate(nextPrearmed, currentDoc, latestNowCycle, latestNowSec);
    })();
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
    currentActivePattern = evaluated.pattern;

    if (quantize === 'beat' && cyclist.started) {
      const nowCycle = Math.max(0, cyclist.now());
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
        prearmedTransition.basePattern = evaluated.pattern;
        lastValidPattern = evaluated.pattern;
        return;
      }

      if (prearmedTransition && switchAtCycle < prearmedTransition.transitionCycle) {
        prearmedTransition.basePattern = evaluated.pattern;
        const beatWrappedBase = createQuantizedTransitionPattern(
          bundle.core.Pattern,
          basePattern,
          evaluated.pattern,
          switchAtCycle,
        );
        const fullWrapped = createQuantizedTransitionPattern(
          bundle.core.Pattern,
          beatWrappedBase,
          prearmedTransition.targetPattern,
          prearmedTransition.transitionCycle,
        );
        lastValidPattern = evaluated.pattern;
        await safeSetPattern(fullWrapped);
        return;
      }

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
      await safeSetPattern(wrapped);
    } else {
      pendingTransition = null;
      lastValidPattern = evaluated.pattern;
      if (prearmedTransition && Math.max(0, cyclist.now()) < prearmedTransition.transitionCycle) {
        prearmedTransition.basePattern = evaluated.pattern;
        const wrapped = createQuantizedTransitionPattern(
          bundle.core.Pattern,
          evaluated.pattern,
          prearmedTransition.targetPattern,
          prearmedTransition.transitionCycle,
        );
        await safeSetPattern(wrapped);
      } else {
        await safeSetPattern(evaluated.pattern);
      }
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
    const doc = currentDoc;
    const soundType = soundTypeOf(doc, nodeId);
    meters.recordHit(nodeId, fireTime, hitLevel01(soundType, val));
    if (!doc || !doc.meta.autoSidechain || !fxGraph || soundType !== 'kick') return;

    const sound = doc.nodes.find((n) => n.id === nodeId);
    const isInternalKickTimbreLayer =
      val !== undefined &&
      (val.s === 'sbd' || (typeof val.cutoff === 'number' && val.cutoff < 300));
    if (sound && sound.kind === 'sound' && sound.soundType === 'kick' && sound.params.sidechainTrigger && !isInternalKickTimbreLayer) {
      if (!wasSidechainRecentlyTriggered(fireTime)) {
        recordSidechainTime(fireTime);
        fxGraph.triggerSidechain(fireTime, clampBpm(doc.meta.bpm));
      }
    }
  };

  /**
   * The audio step: advance the Stage sequencer to the AudioContext clock and apply Stage
   * changes, gates, pre-arming and the chop. The transport clock's interval drives it, so it
   * keeps running in a background tab. Idempotent: the visual step calls it for a fresh tick.
   */
  const stepAudio = (): ReturnType<StageSequencer['advanceToCycle']> | null => {
    if (!playing || disposed || !ctx || !cyclist || !sequencer || !currentDoc || !fxGraph || !masterBus) {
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
      clearDebounceTimer();
      const matchedPrearmed =
        prearmedTransition !== null &&
        prearmedTransition.stageId === tick.currentStageId &&
        Math.abs(prearmedTransition.transitionCycle - tick.stageEntryCycle) < 1e-6;

      if (matchedPrearmed && prearmedTransition) {
        const promoted = prearmedTransition;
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

        const expectedCode = compileStageCached(
          currentDoc,
          tick.currentStageId,
          tick.stageEntryCycle,
        ).code;
        if (expectedCode !== promoted.code) {
          void commitPatternFromDoc(
            currentDoc,
            tick.currentStageId,
            tick.stageEntryCycle,
            'instant',
          );
        }
      } else {
        clearPrearmedTransition();
        fxGraph.setActiveStageGate(tick.currentStageId, nowSec);
        fxGraph.updateStageProgress(tick.currentStageId, tick.stageProgress01, nowSec);
        void commitPatternFromDoc(
          currentDoc,
          tick.currentStageId,
          tick.stageEntryCycle,
          'instant',
        );
      }
    } else {
      fxGraph.updateStageProgress(tick.currentStageId, tick.stageProgress01, nowSec);
    }

    prearmTransitionIfNeeded(currentDoc, nowCycle, nowSec);
    scheduleLiveChopIfNeeded(currentDoc, nowSec);
    return tick;
  };

  /** The visual step (requestAnimationFrame): meters and one frame for the UI. */
  const stepVisual = (): void => {
    const tick = stepAudio();
    if (!tick || !ctx || !masterBus) return;
    const nowSec = Number.isFinite(ctx.currentTime) ? ctx.currentTime : 0;
    const dt = lastFrameAudioTime >= 0 ? Math.max(0, Math.min(0.1, nowSec - lastFrameAudioTime)) : 0.016;
    lastFrameAudioTime = nowSec;
    meters.update(nowSec, dt);
    emitVisualFrame({
      playing: true,
      currentStageId: tick.currentStageId,
      pendingStageId: tick.pendingStageId,
      barInStage: tick.stageBar,
      stageBars: tick.stageBars,
      beatInBar: tick.beatInBar,
      step16: tick.step16,
      stageProgress01: tick.stageProgress01,
      activeVoicePulses: { ...meters.pulses },
      levels: { ...meters.levels },
      masterLevels: masterBus.readLevels(),
    });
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

    if (fxGraph && ctx) {
      fxGraph.setActiveStageGate('__stopped__', ctx.currentTime || 0);
    }

    clearPrearmedTransition();
    pendingTransition = null;
    lastValidPattern = null;
    currentActivePattern = null;
    lastCommittedCode = '';
    lastFrameAudioTime = -1;
    chopScheduledUntilSec = 0;
    meters.clear();
    recentSidechainTimes = [];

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
        levels: {},
        masterLevels: masterBus ? masterBus.readLevels() : emptyMasterLevels(),
      });
    }
  };

  return {
    async start(doc: PatchDocument): Promise<void> {
      if (disposed) return;
      assertLiveAudioAvailable();
      // No await before this line: the context must be created inside the user's gesture.
      const resumed = openContextInGesture();
      if (playing) {
        stopInternal(false);
      }

      const runToken = ++activeRunToken;
      currentDoc = doc;

      const bundle = await ensureAudioReady(resumed);
      assertLiveAudioAvailable();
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
      currentActivePattern = initialPattern;
      lastCommittedCode = initialCode;
      pendingTransition = null;
      clearPrearmedTransition();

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
        // Mute, solo and bypass ramp in place (no graph rebuild, no click).
        if (mixStateChanged(prevDoc, doc)) {
          fxGraph.applyMixState(doc, safeBpm, nowSec);
          chopModeOrBpmDirty = true;
        }

        for (const node of doc.nodes) {
          if (node.kind === 'sound') {
            const previous = prevById.get(node.id);
            if (previous !== node) fxGraph.updateSoundParams(node, nowSec);
            continue;
          }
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
        clearPrearmedTransition();
        void commitPatternFromDoc(doc, tick.currentStageId, tick.stageEntryCycle, 'instant');
        emitVisualFrame({
          playing: true,
          currentStageId: tick.currentStageId,
          pendingStageId: tick.pendingStageId,
          barInStage: tick.stageBar,
          stageBars: tick.stageBars,
          beatInBar: tick.beatInBar,
          step16: tick.step16,
          stageProgress01: tick.stageProgress01,
          activeVoicePulses: { ...meters.pulses },
          levels: { ...meters.levels },
          masterLevels: masterBus.readLevels(),
        });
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
      if (playing && currentDoc && ctx && cyclist) {
        const nowCycle = Math.max(0, cyclist.now());
        prearmTransitionIfNeeded(currentDoc, nowCycle, ctx.currentTime);
      }
    },

    async previewPreset(
      presetId: string,
      bpm: number,
      rootNote: string,
      scale: ScaleName,
    ): Promise<void> {
      if (disposed) return;
      const run = ++previewRun;
      assertLiveAudioAvailable();
      const preset = getPresetById(presetId);
      if (!preset || preset.kind !== 'sound') {
        return;
      }

      // No await before this line: the context must be created inside the user's gesture.
      const resumed = openContextInGesture();
      const bundle = await ensureAudioReady(resumed);
      assertLiveAudioAvailable();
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

      if (disposed || !ctx || run !== previewRun) return;
      assertLiveAudioAvailable();

      const audio = ctx;
      const now = audio.currentTime;
      // While the song plays, the preview lands on its next beat, in step with the bar.
      const sync = playing && cyclist ? alignPreviewToSong(cyclist, cps, now) : null;
      const fromCycle = sync?.fromCycle ?? 0;
      const startAt = now + (sync?.leadSec ?? MIN_PREVIEW_LEAD_SEC);

      if (previewGate) {
        const currentGain = previewGate.gain.value;
        previewGate.gain.cancelScheduledValues(now);
        previewGate.gain.setValueAtTime(currentGain, now);
        previewGate.gain.linearRampToValueAtTime(0, now + 0.01);
        previewGate.gain.setValueAtTime(1, startAt - 0.005);
      }

      const haps = pattern
        .queryArc(fromCycle, fromCycle + 1, { _cps: cps })
        .filter((h) => h.hasOnset())
        .sort(
          (a, b) =>
            (a.whole?.begin.valueOf() ?? a.part.begin.valueOf()) -
            (b.whole?.begin.valueOf() ?? b.part.begin.valueOf()),
        );

      const events = haps.map((hap) => {
        const onsetCycle = hap.whole?.begin.valueOf() ?? hap.part.begin.valueOf();
        const t = startAt + (onsetCycle - fromCycle) / cps;
        const hapDurSec = Math.max(0.01, Number(hap.duration) / cps);
        const fire = (): void => {
          try {
            const maybePromise = bundle.webaudio.webaudioOutput(
              hap,
              Math.max(0, t - audio.currentTime),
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
        };
        return { at: t, fire };
      });
      cancelPreviewNotes();
      cancelPreviewNotes = scheduleAhead(events, () => audio.currentTime);
      previewState.scheduled(startAt - now + 1 / cps);
    },

    stopPreview(): void {
      previewRun += 1;
      cancelPreviewNotes();
      cancelPreviewNotes = () => undefined;
      previewState.end();
      if (!ctx || !previewGate) return;
      const now = ctx.currentTime;
      previewGate.gain.cancelScheduledValues(now);
      previewGate.gain.setValueAtTime(previewGate.gain.value, now);
      previewGate.gain.linearRampToValueAtTime(0, now + 0.03);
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

    subscribeContextState(cb: (state: LiveContextState) => void): () => void {
      return contextWatcher.subscribe(cb);
    },

    getMasterBus(): MasterBus | null {
      return masterBus;
    },

    getAudioContext(): AudioContext | null {
      return ctx;
    },

    getVoiceLevels(): Readonly<Record<string, number>> {
      return meters.levels;
    },

    dispose(): void {
      if (disposed) return;
      stopInternal(false);
      disposed = true;
      cancelPreviewNotes();

      visualListeners.clear();
      errorListeners.clear();
      contextWatcher.dispose();
      unsubscribeCodeOverrides();

      releaseAudioGraph();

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
