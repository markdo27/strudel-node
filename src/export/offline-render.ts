// SPDX-License-Identifier: AGPL-3.0-or-later
import type { StrudelBundle } from '../audio/audio-boot';
import { createFxAudioGraph } from '../audio/fx-graph';
import { createMasterBus } from '../audio/master-bus';
import { StudioAudioController } from '../audio/studio-controller';
import type { PatchDocument } from '../model/schema';
import type { TopologyAnalysis } from '../model/topology';
import type { ExportEvent } from './pattern-events';
import { stemTopology, type ExportStemPlan } from './stem-plan';

export const EXPORT_SAMPLE_RATE = 44100;
export const checkAbort = (signal?: AbortSignal): void => {
  if (signal?.aborted) throw new DOMException('Export cancelled.', 'AbortError');
};
export const yieldToBrowser = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0));

export interface RenderStemOptions {
  bundle: StrudelBundle; doc: PatchDocument; topology: TopologyAnalysis; stem: ExportStemPlan;
  events: readonly ExportEvent[]; kickOnsets: readonly number[]; frames: number;
  bakeSidechain: boolean; signal?: AbortSignal; onSlice?: (ratio: number) => void;
}

/**
 * One DSP graph survives every slice. Offline suspend/resume schedules eight bars ahead,
 * keeping note-node memory bounded without resetting filters, reverbs or sustained notes.
 * Only the final stereo PCM buffer spans the full song, not every instrument at once.
 */
export async function renderOfflineStem(options: RenderStemOptions): Promise<[Float32Array, Float32Array]> {
  checkAbort(options.signal);
  const { bundle, doc, stem } = options;
  const ctx = new OfflineAudioContext(2, options.frames, EXPORT_SAMPLE_RATE);
  const graph = createFxAudioGraph(ctx, ctx.destination, { bakeSidechain: options.bakeSidechain });
  const controller = new StudioAudioController(ctx, { onOrbitCreated: (orbit, output) => output.connect(graph.getOrbitInput(orbit)) });
  graph.syncTopology(doc, stemTopology(doc, options.topology, stem));
  graph.scheduleOfflineAutomation(doc, stemTopology(doc, options.topology, stem), doc.meta.bpm, options.kickOnsets);
  bundle.webaudio.setAudioContext(ctx);
  bundle.webaudio.setSuperdoughAudioController(controller);
  // Future notes must not be stolen before offline time has advanced to their onsets.
  await bundle.webaudio.initAudio({ maxPolyphony: 16384 });
  const sounds = new Set(stem.soundNodeIds), cps = doc.meta.bpm / 240;
  const events = options.events.filter(event => sounds.has(event.soundId));
  const songSeconds = options.frames / EXPORT_SAMPLE_RATE;
  const sliceSeconds = 8 / cps;
  const lookaheadSeconds = 1 / cps;
  let eventIndex = 0;
  const scheduleUntil = async (end: number): Promise<void> => {
    while (eventIndex < events.length && events[eventIndex].cycle / cps < end) {
      checkAbort(options.signal);
      const event = events[eventIndex++], time = event.cycle / cps;
      event.hap.ensureObjectValue?.();
      // superdough mutates its value (duration and effect defaults). A copy keeps later stem
      // renders and MIDI derived from the same musical event independent of render order.
      await bundle.webaudio.superdough({ ...event.hap.value }, time, Math.max(0.001, event.durationCycles / cps), cps, event.cycle);
    }
  };
  let rendered: Promise<AudioBuffer> | null = null;
  try {
    let scheduledEnd = Math.min(songSeconds, sliceSeconds);
    await scheduleUntil(scheduledEnd);
    let pause = scheduledEnd < songSeconds ? ctx.suspend(Math.max(0, scheduledEnd - lookaheadSeconds)) : null;
    rendered = ctx.startRendering();
    // Attach rejection handling immediately, even while awaiting a suspension.
    void rendered.catch(() => undefined);
    while (pause) {
      await pause;
      checkAbort(options.signal);
      scheduledEnd = Math.min(songSeconds, scheduledEnd + sliceSeconds);
      await scheduleUntil(scheduledEnd);
      options.onSlice?.(Math.min(0.98, scheduledEnd / songSeconds));
      pause = scheduledEnd < songSeconds ? ctx.suspend(scheduledEnd - lookaheadSeconds) : null;
      await ctx.resume();
      await yieldToBrowser();
    }
    const buffer = await rendered;
    checkAbort(options.signal);
    options.onSlice?.(1);
    return [Float32Array.from(buffer.getChannelData(0)), Float32Array.from(buffer.getChannelData(1))];
  } finally {
    graph.dispose(); controller.reset();
    // Never resume an aborted suspended OfflineAudioContext: leaving it parked after graph/controller
    // teardown prevents background render callbacks from overlapping the next live or offline session.
    if (!options.signal?.aborted && ctx.state === 'suspended' && rendered) {
      void ctx.resume().catch(() => undefined);
    }
  }
}

/** Live's master treatment is excluded from stems and applied once to their summed reference. */
export async function renderReferenceMaster(doc: PatchDocument, channels: [Float32Array, Float32Array]): Promise<[Float32Array, Float32Array]> {
  const ctx = new OfflineAudioContext(2, channels[0].length, EXPORT_SAMPLE_RATE);
  const bus = createMasterBus(ctx, ctx.destination, { enableAnalyser: false });
  const master = doc.nodes.find(node => node.kind === 'master');
  bus.input.gain.value = master?.kind === 'master' ? master.gain : 1;
  const buffer = ctx.createBuffer(2, channels[0].length, EXPORT_SAMPLE_RATE);
  buffer.copyToChannel(Float32Array.from(channels[0]), 0); buffer.copyToChannel(Float32Array.from(channels[1]), 1);
  const source = ctx.createBufferSource(); source.buffer = buffer; source.connect(bus.input); source.start();
  try { const output = await ctx.startRendering(); return [Float32Array.from(output.getChannelData(0)), Float32Array.from(output.getChannelData(1))]; }
  finally { source.disconnect(); bus.disconnect(); }
}
