// SPDX-License-Identifier: AGPL-3.0-or-later
import type { StrudelHap, StrudelPattern } from '@strudel/core';
import type { StrudelBundle } from '../audio/audio-boot';
import { compileTrackForExport } from '../compiler/strudel-compiler';
import type { PatchDocument, SoundNode } from '../model/schema';
import { noteNameToMidi } from '../model/scales';
import type { MidiTrackInput } from './midi-writer';

export interface ExportEvent { hap: StrudelHap; soundId: string; cycle: number; durationCycles: number }
export interface ExportPatterns { patterns: Map<string, StrudelPattern>; events: ExportEvent[]; midiTracks: MidiTrackInput[]; kickOnsets: number[] }
function drumPitch(sound: SoundNode, value: Record<string, unknown>): number {
  if (sound.soundType === 'kick') return 36;
  if (sound.soundType === 'hihat') return String(value.s).includes('_oh') ? 46 : 42;
  if (String(value.s).includes('_cp')) return 39;
  if (String(value.s).includes('_rm')) return 37;
  if (String(value.s).includes('_cr')) return 49;
  return 38;
}
export async function collectExportPatterns(bundle: StrudelBundle, doc: PatchDocument, totalBars: number): Promise<ExportPatterns> {
  const patterns = new Map<string, StrudelPattern>(), events: ExportEvent[] = [], midiTracks: MidiTrackInput[] = [], kickOnsets: number[] = [];
  const cps = doc.meta.bpm / 240;
  for (const sound of doc.nodes) {
    if (sound.kind !== 'sound') continue;
    const plan = compileTrackForExport(doc, sound.id);
    if (plan.isSilent) continue;
    const result = await bundle.core.evaluate(plan.code, bundle.transpiler.transpiler);
    if (!bundle.core.isPattern(result.pattern)) throw new Error(`Could not prepare ${sound.label}.`);
    const pattern = result.pattern;
    patterns.set(sound.id, pattern);
    const midi: MidiTrackInput = { name: sound.label, channel: ['kick', 'hihat', 'snare'].includes(sound.soundType) ? 9 : undefined, notes: [] };
    const noteKeys = new Map<string, number>();
    // Query one bar at a time so very long arrangements do not build a huge intermediate array.
    for (let bar = 0; bar < totalBars; bar++) {
      for (const hap of pattern.queryArc(bar, bar + 1, { _cps: cps })) {
        if (!hap.hasOnset()) continue;
        const cycle = Number(hap.whole?.begin ?? hap.part.begin), durationCycles = Number(hap.duration);
        if (!Number.isFinite(cycle) || cycle < bar || cycle >= bar + 1 || !Number.isFinite(durationCycles)) continue;
        events.push({ hap, soundId: sound.id, cycle, durationCycles });
        const value = hap.value;
        // Internal sub and low-passed rumble layers are timbre, not extra GM kick hits or sidechain triggers.
        if (sound.soundType === 'kick' && (value.s === 'sbd' || (typeof value.cutoff === 'number' && value.cutoff < 300))) continue;
        if (sound.soundType === 'kick' && sound.params.sidechainTrigger) kickOnsets.push(cycle / cps);
        let pitch: number;
        if (midi.channel === 9) pitch = drumPitch(sound, value);
        else if (typeof value.note === 'number') pitch = value.note;
        else if (typeof value.note === 'string') { try { pitch = noteNameToMidi(value.note); } catch { continue; } }
        else continue;
        const startBeat = cycle * 4, durationBeats = Math.max(1 / 480, Math.min(durationCycles * 4, totalBars * 4 - startBeat));
        const velocity = Math.max(1, Math.min(127, Math.round((typeof value.gain === 'number' ? value.gain : 0.8) * 110)));
        const key = `${Math.round(startBeat * 480)}:${Math.round(pitch)}`;
        const existing = noteKeys.get(key);
        // Kick sub/rumble layers share one musical drum hit in MIDI, not several stacked notes.
        if (existing !== undefined) { midi.notes[existing].velocity = Math.max(midi.notes[existing].velocity, velocity); continue; }
        noteKeys.set(key, midi.notes.length); midi.notes.push({ pitch, startBeat, durationBeats, velocity });
      }
    }
    midiTracks.push(midi);
  }
  events.sort((a, b) => a.cycle - b.cycle);
  return { patterns, events, midiTracks, kickOnsets: [...new Set(kickOnsets)].sort((a, b) => a - b) };
}
