// SPDX-License-Identifier: AGPL-3.0-or-later
import { strToU8, zipSync, type Zippable } from 'fflate';
import { loadStrudelBundle } from '../audio/audio-boot';
import { acquireOfflineSession } from '../audio/audio-session';
import { liveEngine } from '../audio/live-engine';
import { analyzeTopology } from '../model/topology';
import { validatePatchDocument, type PatchDocument } from '../model/schema';
import { TECHNO_SAMPLE_BASE_URL, TECHNO_SAMPLE_MAP } from '../presets/sample-manifest';
import { buildAbletonLive12Als, sanitizeFileSlug, type AlsStemEntry } from './als-writer';
import { masterToLufs } from './master-lufs';
import { writeMidiFile } from './midi-writer';
import { checkAbort, EXPORT_SAMPLE_RATE, renderOfflineStem, renderReferenceMaster, yieldToBrowser } from './offline-render';
import { collectExportPatterns } from './pattern-events';
import { arrangementTiming, planExportStems } from './stem-plan';
import type { AbletonExporter } from './types';
import { encodeStereoWav16 } from './wav-encoder';

export { planExportStems } from './stem-plan';
export type { ExportStemPlan } from './stem-plan';

/** Client-side project builder. Never uploads the set, samples or recording. */
export const exportAbletonProjectZip: AbletonExporter = async (input, options) => {
  checkAbort(options.signal);
  const validated = validatePatchDocument(input);
  if (!validated.ok) throw new Error(`The set cannot be exported: ${validated.error}`);
  // Freeze the musical input so edits while rendering cannot alter a half-built project.
  const doc: PatchDocument = structuredClone(validated.doc);
  const { totalBars, markers } = arrangementTiming(doc), cps = doc.meta.bpm / 240;
  const frames = Math.max(1, Math.round(totalBars / cps * EXPORT_SAMPLE_RATE));
  // RIFF/ZIP limits and browser typed-array limits must fail before allocating large buffers.
  const plans = planExportStems(doc);
  const estimatedBytes = frames * 4 * (plans.length + (options.includeMasterMix ? 3 : 0));
  if (frames > 0x1fffffff || estimatedBytes > 1500 * 1024 * 1024) throw new Error('This set is too large for a browser export. Reduce the section lengths or the number of layers.');
  const releaseSession = acquireOfflineSession();
  const progress = (step: Parameters<NonNullable<typeof options.onProgress>>[0]['step'], ratio: number, detail?: string) => options.onProgress?.({ step, ratio, detail });
  let bundle: Awaited<ReturnType<typeof loadStrudelBundle>> | null = null;
  let previousController: unknown = null;
  const previousContext = liveEngine.getAudioContext();
  liveEngine.stop();
  try {
    progress('prepare', 0, 'Preparing the set'); await yieldToBrowser(); checkAbort(options.signal);
    bundle = await loadStrudelBundle(); checkAbort(options.signal);
    if (previousContext) previousController = bundle.webaudio.getSuperdoughAudioController();
    bundle.mini.miniAllStrings();
    await bundle.core.evalScope(bundle.core, bundle.mini, bundle.tonal, bundle.webaudio, { setcps: () => bundle!.core.silence, setCps: () => bundle!.core.silence });
    await bundle.webaudio.registerSynthSounds();
    await bundle.webaudio.samples(TECHNO_SAMPLE_MAP, TECHNO_SAMPLE_BASE_URL);
    const patterns = await collectExportPatterns(bundle, doc, totalBars); checkAbort(options.signal);
    const topology = analyzeTopology(doc), slug = sanitizeFileSlug(doc.meta.name), files: Zippable = {};
    const entries: AlsStemEntry[] = [], names = new Map<string, number>();
    const mix: [Float32Array, Float32Array] | null = options.includeMasterMix ? [new Float32Array(frames), new Float32Array(frames)] : null;
    let largestStemPeak = 0;
    const render = async (index: number, gain: number, secondPass = false): Promise<void> => {
      const plan = plans[index];
      const channels = await renderOfflineStem({ bundle: bundle!, doc, topology, stem: plan, events: patterns.events,
        kickOnsets: patterns.kickOnsets, frames, bakeSidechain: options.bakeSidechain, signal: options.signal,
        onSlice: ratio => progress('render', (secondPass ? 0.65 : 0.05) + (index + ratio) / Math.max(1, plans.length) * (secondPass ? 0.1 : 0.6), plan.name),
      });
      for (let i = 0; i < frames; i++) {
        if (!Number.isFinite(channels[0][i]) || !Number.isFinite(channels[1][i])) throw new Error(`The ${plan.name} layer produced invalid audio.`);
        largestStemPeak = Math.max(largestStemPeak, Math.abs(channels[0][i]), Math.abs(channels[1][i]));
        if (!secondPass && mix) { mix[0][i] += channels[0][i]; mix[1][i] += channels[1][i]; }
        if (gain !== 1) { channels[0][i] *= gain; channels[1][i] *= gain; }
      }
      const path = entries[index].relativePath;
      files[path] = [encodeStereoWav16(...channels, EXPORT_SAMPLE_RATE), { level: 0 }];
    };
    plans.forEach((plan, i) => {
      const base = sanitizeFileSlug(plan.name), n = names.get(base) ?? 0; names.set(base, n + 1);
      entries.push({ trackName: plan.name, relativePath: `Samples/${String(i + 1).padStart(2, '0')}_${base}${n ? `_${n + 1}` : ''}_${doc.meta.bpm}bpm.wav`, fileSize: 44 + frames * 4, frames });
    });
    for (let i = 0; i < plans.length; i++) { checkAbort(options.signal); await render(i, 1); await yieldToBrowser(); }
    // One shared reduction protects 16-bit stems without changing their relative balance.
    const headroomGain = largestStemPeak > 0.98 ? 0.98 / largestStemPeak : 1;
    if (headroomGain < 1) for (let i = 0; i < plans.length; i++) { checkAbort(options.signal); await render(i, headroomGain, true); await yieldToBrowser(); }
    checkAbort(options.signal);
    if (mix) {
      progress('master', 0.78, 'Matching the reference mix'); await yieldToBrowser();
      // The checkbox controls editable stems. The mastered reference always retains the
      // live set's ducking, so it is still useful as a mix reference when stems are dry.
      const referenceInput = options.bakeSidechain ? mix : await renderOfflineStem({
        bundle, doc, topology, stem: { id: 'reference', name: 'Reference mix', kind: 'fx',
          soundNodeIds: [...new Set(plans.flatMap(plan => plan.soundNodeIds))],
          fxNodeIds: [...new Set(plans.flatMap(plan => plan.fxNodeIds))], outputEdgeIds: plans.flatMap(plan => plan.outputEdgeIds),
        }, events: patterns.events, kickOnsets: patterns.kickOnsets, frames, bakeSidechain: true, signal: options.signal,
      });
      const mastered = masterToLufs(await renderReferenceMaster(doc, referenceInput), EXPORT_SAMPLE_RATE, -14);
      checkAbort(options.signal);
      const path = `Samples/Master_Mix_${doc.meta.bpm}bpm.wav`;
      files[path] = [encodeStereoWav16(...mastered, EXPORT_SAMPLE_RATE), { level: 0 }];
      entries.push({ trackName: 'Master Mix (-14 LUFS reference)', relativePath: path, fileSize: 44 + frames * 4, frames, muted: true });
    }
    progress('midi', 0.87, 'Writing notes and section markers'); await yieldToBrowser(); checkAbort(options.signal);
    patterns.midiTracks.forEach((track, index) => { files[`MIDI/${String(index + 1).padStart(2, '0')}_${sanitizeFileSlug(track.name)}.mid`] = writeMidiFile({ bpm: doc.meta.bpm, tracks: [track], markers }); });
    files['MIDI/All_Tracks.mid'] = writeMidiFile({ bpm: doc.meta.bpm, tracks: patterns.midiTracks, markers });
    files[`${slug}.als`] = await buildAbletonLive12Als({ trackName: doc.meta.name, bpm: doc.meta.bpm, sampleRate: EXPORT_SAMPLE_RATE, totalBeats: totalBars * 4, stems: entries, locators: markers });
    files['README.txt'] = strToU8(`Strudel Node Studio - ${doc.meta.name}\n\nOpen ${slug}.als in Ableton Live 12. Keep Samples beside the set.\n${doc.meta.bpm} BPM | 4/4 | ${totalBars} bars | ${EXPORT_SAMPLE_RATE} Hz stereo PCM\nStems are pre-master, with one shared headroom gain of ${headroomGain.toFixed(8)}. Preserve their relative fader levels.\nSidechain ducking baked: ${options.bakeSidechain ? 'yes' : 'no'}.\nThe optional Master Mix is a mastered reference and starts muted, so it never doubles the stems.\nMIDI files contain notes and structure markers, without instruments or audio effects.\nDSP uses the same Strudel voices and WebAudio FX graph as live playback.\n`);
    progress('package', 0.95, 'Packing the project'); await yieldToBrowser(); checkAbort(options.signal);
    const zipped = zipSync(files, { level: 0 }); checkAbort(options.signal);
    progress('package', 1, 'Project ready');
    return { filename: `${slug}_Ableton_Live12.zip`, blob: new Blob([Uint8Array.from(zipped).buffer], { type: 'application/zip' }) };
  } finally {
    if (bundle) {
      (bundle.webaudio as typeof bundle.webaudio & { setMaxPolyphony: (value: number) => void }).setMaxPolyphony(128);
      bundle.webaudio.setAudioContext(previousContext);
      bundle.webaudio.setSuperdoughAudioController(previousController);
      bundle.webaudio.resetGlobalEffects();
    }
    releaseSession();
  }
};
