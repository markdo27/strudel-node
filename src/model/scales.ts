import type { DarkPadParams, ScaleName } from './schema';

export const ROOT_NOTES: readonly string[] = [
  'C',
  'C#',
  'D',
  'Eb',
  'E',
  'F',
  'F#',
  'G',
  'Ab',
  'A',
  'Bb',
  'B',
];

export const SCALE_INTERVALS: Record<ScaleName, readonly number[]> = {
  minor: [0, 2, 3, 5, 7, 8, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  harmonicMinor: [0, 2, 3, 5, 7, 8, 11],
};

const NOTE_BASE_PC: Record<string, number> = {
  c: 0,
  d: 2,
  e: 4,
  f: 5,
  g: 7,
  a: 9,
  b: 11,
};

const PROGRESSION_DEGREES: Record<DarkPadParams['progressionId'], readonly (readonly number[])[]> = {
  fm9_drone: [
    [0, 2, 4, 8],
    [0, 2, 4, 6],
    [3, 5, 7, 9],
    [0, 2, 4, 8],
  ],
  dub_minor: [
    [0, 2, 4, 6],
    [0, 2, 4, 6],
    [5, 7, 9, 11],
    [3, 5, 7, 9],
  ],
  berlin_tension: [
    [0, 2, 4],
    [1, 3, 5, 7],
    [3, 5, 7],
    [4, 6, 8, 10],
  ],
  /** Dub techno minor 9th stabs: root, 5th, 7th, 9th and the 3rd on top, moving i, VI, i, iv. */
  dub_m9: [
    [0, 4, 6, 8, 9],
    [5, 9, 11, 13, 14],
    [0, 4, 6, 8, 9],
    [3, 7, 9, 11, 12],
  ],
  hypnotic_fifth: [
    [0, 4, 7],
    [0, 3, 7],
    [4, 7, 11],
    [0, 4, 6, 7],
  ],
};

function rootNoteToPitchClass(rootNote: string): number {
  const match = /^([a-gA-G])([#b]?)$/.exec(rootNote.trim());
  if (!match) {
    throw new Error(`Invalid root note: ${rootNote}`);
  }
  const base = NOTE_BASE_PC[match[1].toLowerCase()];
  const accidental = match[2] === '#' ? 1 : match[2] === 'b' ? -1 : 0;
  return ((base + accidental) % 12 + 12) % 12;
}

function midiToStrudelNote(midi: number): string {
  const pc = ((midi % 12) + 12) % 12;
  const octave = Math.floor(midi / 12) - 1;
  const cleanOctave = octave === 0 ? 0 : octave;
  return `${ROOT_NOTES[pc].toLowerCase()}${cleanOctave}`;
}

export function noteNameToMidi(note: string): number {
  const match = /^([a-gA-G])([#b]?)(-?\d+)$/.exec(note.trim());
  if (!match) {
    throw new Error(`Invalid note name: ${note}`);
  }
  const base = NOTE_BASE_PC[match[1].toLowerCase()];
  const accidental = match[2] === '#' ? 1 : match[2] === 'b' ? -1 : 0;
  const octave = Number.parseInt(match[3], 10);
  return (octave + 1) * 12 + base + accidental;
}

export function degreeToNote(
  rootNote: string,
  scale: ScaleName,
  degree: number,
  octave: number,
): string {
  const intervals = SCALE_INTERVALS[scale];
  const len = intervals.length;
  const rounded = Math.round(degree);
  const cleanDegree = rounded === 0 ? 0 : rounded;
  const octaveShift = Math.floor(cleanDegree / len);
  const scaleIndex = ((cleanDegree % len) + len) % len;

  const rootPc = rootNoteToPitchClass(rootNote);
  const rootMidi = (octave + 1) * 12 + rootPc;
  const midi = rootMidi + octaveShift * 12 + intervals[scaleIndex];
  return midiToStrudelNote(midi);
}

export function chordProgressionNotes(
  rootNote: string,
  scale: ScaleName,
  progressionId: DarkPadParams['progressionId'],
  baseOctave = 3,
): string[][] {
  const template = PROGRESSION_DEGREES[progressionId];
  return template.map((chordDegrees) =>
    chordDegrees.map((deg) => degreeToNote(rootNote, scale, deg, baseOctave)),
  );
}
