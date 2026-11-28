// SPDX-License-Identifier: AGPL-3.0-or-later

export interface StageMarker { beat: number; name: string }
export interface MidiNoteInput { pitch: number; startBeat: number; durationBeats: number; velocity: number }
export interface MidiTrackInput { name: string; notes: MidiNoteInput[]; /** Zero-based; 9 is GM drums. */ channel?: number }
export interface MidiFileOptions { bpm: number; tracks: MidiTrackInput[]; markers: StageMarker[] }

const PPQ = 480;
const encoder = new TextEncoder();
const text = (s: string) => Array.from(encoder.encode(s));
const uint32 = (v: number) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
const uint16 = (v: number) => [(v >>> 8) & 255, v & 255];
function vlq(value: number): number[] {
  let v = Math.max(0, Math.min(0x0fffffff, Math.round(value)));
  const bytes = [v & 127];
  while ((v >>>= 7)) bytes.unshift((v & 127) | 128);
  return bytes;
}
const meta = (type: number, data: number[]) => [255, type, ...vlq(data.length), ...data];
interface Event { tick: number; priority: number; bytes: number[] }
function trackChunk(events: Event[]): number[] {
  events.sort((a, b) => a.tick - b.tick || a.priority - b.priority);
  let previous = 0;
  const data: number[] = [];
  for (const event of events) {
    data.push(...vlq(event.tick - previous), ...event.bytes);
    previous = event.tick;
  }
  data.push(0, 255, 47, 0);
  return [...text('MTrk'), ...uint32(data.length), ...data];
}

/** Standard MIDI File type 1, one conductor track plus one track per instrument. */
export function writeMidiFile(options: MidiFileOptions): Uint8Array {
  const bpm = Math.min(240, Math.max(40, Number.isFinite(options.bpm) ? options.bpm : 132));
  const tempo = Math.round(60000000 / bpm);
  const conductor: Event[] = [
    { tick: 0, priority: 0, bytes: meta(3, text('Song structure')) },
    { tick: 0, priority: 1, bytes: meta(81, [(tempo >>> 16) & 255, (tempo >>> 8) & 255, tempo & 255]) },
    { tick: 0, priority: 2, bytes: meta(88, [4, 2, 24, 8]) },
  ];
  for (const marker of options.markers) {
    if (Number.isFinite(marker.beat) && marker.beat >= 0) conductor.push({ tick: Math.round(marker.beat * PPQ), priority: 3, bytes: meta(6, text(marker.name)) });
  }
  const chunks = [trackChunk(conductor)];
  options.tracks.forEach((track, index) => {
    const defaultChannel = index % 15;
    const channel = track.channel === undefined ? (defaultChannel >= 9 ? defaultChannel + 1 : defaultChannel) : Math.max(0, Math.min(15, Math.round(track.channel)));
    const events: Event[] = [{ tick: 0, priority: 0, bytes: meta(3, text(track.name)) }];
    for (const note of track.notes) {
      if (![note.pitch, note.startBeat, note.durationBeats, note.velocity].every(Number.isFinite) || note.startBeat < 0 || note.durationBeats <= 0) continue;
      const tick = Math.round(note.startBeat * PPQ);
      const offTick = Math.max(tick + 1, Math.round((note.startBeat + note.durationBeats) * PPQ));
      const pitch = Math.max(0, Math.min(127, Math.round(note.pitch)));
      const velocity = Math.max(1, Math.min(127, Math.round(note.velocity)));
      events.push({ tick, priority: 2, bytes: [0x90 | channel, pitch, velocity] });
      events.push({ tick: offTick, priority: 1, bytes: [0x80 | channel, pitch, 0] });
    }
    chunks.push(trackChunk(events));
  });
  const size = 14 + chunks.reduce((n, chunk) => n + chunk.length, 0);
  const result = new Uint8Array(size);
  result.set([...text('MThd'), ...uint32(6), ...uint16(1), ...uint16(chunks.length), ...uint16(PPQ)]);
  let offset = 14;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; }
  return result;
}
