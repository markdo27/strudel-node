// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The live engine's audio graph: the AudioContext made inside the user's gesture, the master
 * bus, the FX graph, the preview gate and the superdough controller, plus the Strudel scope.
 * Built once per context; a failed set-up is dropped so the next Play retries.
 */

import { TECHNO_SAMPLE_BASE_URL, TECHNO_SAMPLE_MAP } from '../presets/sample-manifest';
import { createAudioContextNow, type StrudelBundle } from './audio-boot';
import { assertLiveAudioAvailable } from './audio-session';
import type { ContextStateWatcher } from './context-state';
import { PREVIEW_ORBIT_ID } from './engine-helpers';
import { createFxAudioGraph, type FxAudioGraph } from './fx-graph';
import { createMasterBus, type MasterBus } from './master-bus';
import { StudioAudioController } from './studio-controller';

export interface AudioGraphHostDeps {
  loadModules(): Promise<StrudelBundle>;
  contextWatcher: Pick<ContextStateWatcher, 'attach'>;
  isDisposed(): boolean;
}

export interface AudioGraphHost {
  readonly ctx: AudioContext | null;
  readonly masterBus: MasterBus | null;
  readonly fxGraph: FxAudioGraph | null;
  readonly controller: StudioAudioController | null;
  readonly previewGate: GainNode | null;
  /** Cached module load. A failure is dropped so the next Play retries instead of failing forever. */
  loadStrudelModules(): Promise<StrudelBundle>;
  /**
   * Runs synchronously at the very start of start()/previewPreset(), still inside the
   * user's click or keypress, so Safari and Chrome treat the context as user-started.
   * Returns the pending resume(); callers await it later together with the modules.
   */
  openContextInGesture(): Promise<void>;
  /** Waits for the gesture's resume() and the (cached) graph set-up. A failed set-up retries next time. */
  ensureAudioReady(resumed: Promise<void>): Promise<StrudelBundle>;
  /** Points superdough at this context and controller again (another engine may have moved it). */
  bindSuperdough(bundle: StrudelBundle): void;
  /** Closes the context and drops every node tied to it. */
  dispose(): void;
}

async function initStrudelScope(bundle: StrudelBundle): Promise<void> {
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
}

export function createAudioGraphHost(deps: AudioGraphHostDeps): AudioGraphHost {
  let ctx: AudioContext | null = null;
  let masterBus: MasterBus | null = null;
  let fxGraph: FxAudioGraph | null = null;
  let controller: StudioAudioController | null = null;
  let previewGate: GainNode | null = null;

  let strudelPromise: Promise<StrudelBundle> | null = null;
  let audioReadyPromise: Promise<StrudelBundle> | null = null;
  let strudelScopeReady = false;

  const loadStrudelModules = (): Promise<StrudelBundle> => {
    if (strudelPromise) return strudelPromise;
    const pending = deps.loadModules();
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

  const createController = (audio: AudioContext, bus: MasterBus): StudioAudioController =>
    new StudioAudioController(audio, {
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
      fallbackDestination: bus.input,
    });

  /** Builds the master bus, FX graph and Strudel scope on the gesture-created context. */
  const prepareAudioGraph = async (): Promise<StrudelBundle> => {
    const bundle = await loadStrudelModules();
    assertLiveAudioAvailable();
    const audio = ctx;
    if (deps.isDisposed() || !audio) return bundle;

    if (!masterBus) {
      masterBus = createMasterBus(audio, audio.destination);
    }
    if (!fxGraph) {
      fxGraph = createFxAudioGraph(audio, masterBus.input, { enableSoundMeters: true });
    }
    if (!previewGate) {
      previewGate = audio.createGain();
      previewGate.gain.value = 1;
      previewGate.connect(masterBus.input);
    }
    if (!controller) {
      controller = createController(audio, masterBus);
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
      await initStrudelScope(bundle);
      strudelScopeReady = true;
    }

    return bundle;
  };

  return {
    get ctx() {
      return ctx;
    },
    get masterBus() {
      return masterBus;
    },
    get fxGraph() {
      return fxGraph;
    },
    get controller() {
      return controller;
    },
    get previewGate() {
      return previewGate;
    },
    loadStrudelModules,
    openContextInGesture(): Promise<void> {
      if (!ctx || ctx.state === 'closed') {
        releaseAudioGraph();
        audioReadyPromise = null;
        ctx = createAudioContextNow();
        deps.contextWatcher.attach(ctx);
      }
      return ctx.state === 'running' ? Promise.resolve() : ctx.resume();
    },
    async ensureAudioReady(resumed: Promise<void>): Promise<StrudelBundle> {
      if (!audioReadyPromise) {
        const pending = prepareAudioGraph();
        audioReadyPromise = pending;
        pending.catch(() => {
          if (audioReadyPromise === pending) audioReadyPromise = null;
        });
      }
      const [bundle] = await Promise.all([audioReadyPromise, resumed]);
      return bundle;
    },
    bindSuperdough(bundle: StrudelBundle): void {
      if (!ctx || !controller) return;
      bundle.webaudio.setAudioContext(ctx);
      bundle.webaudio.setSuperdoughAudioController(controller);
    },
    dispose(): void {
      releaseAudioGraph();
      if (ctx && typeof ctx.close === 'function' && ctx.state !== 'closed') {
        void ctx.close().catch(() => undefined);
      }
      ctx = null;
      audioReadyPromise = null;
    },
  };
}
