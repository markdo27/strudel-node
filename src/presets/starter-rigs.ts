import { HARDGROOVE_RIG, DUB_TECHNO_RIG } from './starter-rigs-extra';
import {
  CLASSIC_PARTS,
  DRY,
  OFF,
  assembleDocument,
  songRig,
  type StarterRigDef,
} from './rig-builders';

export type { StarterRigDef } from './rig-builders';

/*
 * Every set follows one arrangement (see SONG_PARTS): INTRO 16, BUILD 8, MAIN 16, BREAK 16,
 * BUILD 2 8, MAIN 2 16, OUTRO 16. The grid columns below are in that order. The rules:
 * INTRO and OUTRO are kick, hats, percussion and a muffled hint of the motif, so a DJ can mix;
 * one thread sound plays in almost every part in a different version; neighbouring parts share
 * at least two sounds; the BREAK drops the kick but keeps the motif, the space and some light
 * percussion; MAIN 2 adds one more layer than MAIN.
 */

const BERLIN_WAREHOUSE = songRig({
  id: 'berlin-warehouse',
  name: 'Berlin Warehouse',
  vibe: 'warehouse',
  bpm: 134,
  keyLabel: 'F Minor',
  description: 'Pounding 909 kick into deep rumble, Berlin offbeat hats, a 303 acid line that runs the whole track, and a dark drone.',
  rootNote: 'F',
  scale: 'minor',
  swing: 0.14,
  sounds: [
    { id: 'kick-main', presetId: 'kick-warehouse-909', levelDb: -4 },
    { id: 'hat-main', presetId: 'hat-berlin-offbeat', levelDb: 3 },
    { id: 'acid-main', presetId: 'acid-warehouse-scream', levelDb: 2 },
    { id: 'pad-main', presetId: 'pad-fm9-drone', levelDb: 5 },
    { id: 'bass-main', presetId: 'bass-rolling-sub', levelDb: -1 },
    { id: 'roll-main', presetId: 'snare-build-roll' },
    { id: 'stab-main', presetId: 'stab-dub-techno', levelDb: 6 },
    { id: 'perc-main', presetId: 'rim-minimal-click', levelDb: 4 },
  ],
  fxs: [
    { id: 'fx-rumble', presetId: 'fx-rumble', row: 0 },
    { id: 'fx-riser', presetId: 'fx-filter-riser', row: 1 },
    { id: 'fx-delay', presetId: 'fx-tape-delay', row: 2 },
    { id: 'fx-acid-muffle', presetId: 'fx-break-muffle', row: 2, column: 1, label: 'Acid Muffle' },
    { id: 'fx-hall', presetId: 'fx-hall-space', row: 3 },
    { id: 'fx-stab-echo', presetId: 'fx-tape-delay', row: 6, label: 'Stab Echo' },
  ],
  grid: {
    //            INTRO           BUILD         MAIN          BREAK           BUILD 2         MAIN 2          OUTRO
    'kick-main': [DRY, DRY, 'fx-rumble', OFF, DRY, 'fx-rumble', DRY],
    'hat-main': [DRY, DRY, DRY, OFF, DRY, DRY, DRY],
    'perc-main': [DRY, DRY, DRY, DRY, DRY, DRY, DRY],
    'acid-main': ['fx-acid-muffle', 'fx-riser', 'fx-delay', 'fx-acid-muffle', 'fx-riser', 'fx-delay', 'fx-acid-muffle'],
    'pad-main': [OFF, OFF, 'fx-hall', 'fx-hall', 'fx-hall', 'fx-hall', OFF],
    'bass-main': [OFF, OFF, DRY, OFF, OFF, DRY, OFF],
    'roll-main': [OFF, DRY, OFF, OFF, DRY, OFF, OFF],
    'stab-main': [OFF, OFF, OFF, 'fx-stab-echo', 'fx-stab-echo', 'fx-stab-echo', OFF],
  },
});

const ACID_PEAK = songRig({
  id: 'acid-peak',
  name: 'Acid Peak Hour',
  vibe: 'acid',
  bpm: 138,
  keyLabel: 'A Minor',
  description: 'High-velocity 138 BPM 303 screamer over driving 909 drums, rave stabs, a build riser and a cavernous break pad.',
  rootNote: 'A',
  scale: 'minor',
  swing: 0.12,
  // A dense rig: a lower master keeps MAIN off the limiter, so the drop from BUILD survives it.
  masterGain: 0.8,
  sounds: [
    { id: 'kick-acid', presetId: 'kick-warehouse-909', levelDb: -6 },
    { id: 'hat-acid', presetId: 'hat-acid-16th', levelDb: 2 },
    { id: 'clap-acid', presetId: 'clap-industrial-909', levelDb: 3 },
    { id: 'acid-peak', presetId: 'acid-303-peak', levelDb: 2 },
    { id: 'pad-acid', presetId: 'pad-fm9-drone', levelDb: 3 },
    { id: 'roll-acid', presetId: 'snare-build-roll' },
    { id: 'stab-acid', presetId: 'stab-rave-minor', levelDb: 4 },
    { id: 'ping-acid', presetId: 'metal-acid-ping', levelDb: 3 },
  ],
  fxs: [
    { id: 'fx-riser', presetId: 'fx-filter-riser', row: 3 },
    { id: 'fx-acid-echo', presetId: 'fx-acid-echo', row: 3, column: 1 },
    { id: 'fx-acid-muffle', presetId: 'fx-break-muffle', row: 2, label: 'Acid Muffle' },
    { id: 'fx-hall', presetId: 'fx-hall-space', row: 4 },
    { id: 'fx-stab-echo', presetId: 'fx-tape-delay', row: 6, label: 'Stab Echo' },
  ],
  grid: {
    'kick-acid': [DRY, DRY, DRY, OFF, DRY, DRY, DRY],
    'hat-acid': [DRY, DRY, DRY, OFF, DRY, DRY, DRY],
    'clap-acid': [OFF, DRY, DRY, OFF, DRY, DRY, OFF],
    'ping-acid': [DRY, DRY, DRY, DRY, DRY, DRY, DRY],
    'acid-peak': ['fx-acid-muffle', 'fx-riser', 'fx-acid-echo', 'fx-acid-muffle', 'fx-riser', 'fx-acid-echo', 'fx-acid-muffle'],
    'pad-acid': [OFF, OFF, OFF, 'fx-hall', 'fx-hall', 'fx-hall', OFF],
    'roll-acid': [OFF, DRY, OFF, OFF, DRY, OFF, OFF],
    'stab-acid': [OFF, OFF, 'fx-stab-echo', 'fx-stab-echo', OFF, 'fx-stab-echo', OFF],
  },
});

const HYPNOTIC_MINIMAL = songRig({
  id: 'hypnotic-minimal',
  name: 'Hypnotic Minimal',
  vibe: 'minimal',
  bpm: 128,
  keyLabel: 'D Minor',
  description: 'Focused minimal kick, Euclidean hats, rim clicks, rolling sub and dub chords soaked in tape echo from start to end.',
  rootNote: 'D',
  scale: 'minor',
  swing: 0.18,
  // A sparse rig with a tight kick: it sat about 3 LU under the others, so it drives the master harder.
  masterGain: 2,
  sounds: [
    { id: 'kick-min', presetId: 'kick-minimal-tight', levelDb: -6 },
    { id: 'hat-min', presetId: 'hat-euclidean-minimal', levelDb: 6 },
    { id: 'sub-min', presetId: 'bass-rolling-sub', levelDb: -1 },
    { id: 'pad-min', presetId: 'pad-dub-chord', levelDb: 6 },
    { id: 'roll-min', presetId: 'snare-build-roll' },
    { id: 'rim-min', presetId: 'rim-minimal-click', levelDb: 5 },
    { id: 'acid-min', presetId: 'acid-square-hypnotic', levelDb: -2 },
  ],
  fxs: [
    // The hats sweep through a high-pass: a low-pass near 1.4 kHz muffled them away.
    { id: 'fx-filter', presetId: 'fx-thin-air', row: 1 },
    { id: 'fx-delay', presetId: 'fx-tape-delay', row: 3 },
    { id: 'fx-pad-muffle', presetId: 'fx-break-muffle', row: 3, column: 1, label: 'Chord Muffle' },
    { id: 'fx-acid-muffle', presetId: 'fx-break-muffle', row: 6, label: 'Acid Muffle' },
    // The BREAK sat under 1 LU below MAIN: there the acid loses its body, so the drop is felt.
    {
      id: 'fx-acid-thin',
      presetId: 'fx-thin-air',
      row: 6,
      column: 1,
      label: 'Acid Thin Out',
      params: { mode: 'highpass', tone: 0.42, resonance: 0.3, autoMove: 0.22 },
    },
  ],
  grid: {
    'kick-min': [DRY, DRY, DRY, OFF, DRY, DRY, DRY],
    'hat-min': ['fx-filter', 'fx-filter', 'fx-filter', OFF, 'fx-filter', 'fx-filter', 'fx-filter'],
    'rim-min': [DRY, DRY, DRY, DRY, DRY, DRY, DRY],
    'sub-min': [OFF, OFF, DRY, OFF, OFF, DRY, OFF],
    'pad-min': ['fx-pad-muffle', 'fx-delay', 'fx-delay', 'fx-delay', 'fx-delay', 'fx-delay', 'fx-pad-muffle'],
    'acid-min': [OFF, OFF, 'fx-acid-muffle', 'fx-acid-thin', OFF, DRY, OFF],
    'roll-min': [OFF, DRY, OFF, OFF, DRY, OFF, OFF],
  },
});

const INDUSTRIAL_90S = songRig({
  id: 'industrial-90s',
  name: 'Industrial 90s EBM',
  vibe: 'industrial',
  bpm: 124,
  keyLabel: 'C Minor',
  description: 'Hammering industrial kick, cold ticking hats, metallic clangs through Drive & Chop, and a gritty EBM bass that never stops.',
  rootNote: 'C',
  scale: 'minor',
  swing: 0.12,
  masterGain: 0.85,
  sounds: [
    { id: 'kick-ind', presetId: 'kick-industrial-hammer', levelDb: -8 },
    { id: 'metal-ind', presetId: 'metal-ebm-clang', levelDb: 4 },
    { id: 'rim-ind', presetId: 'rim-minimal-click', levelDb: 6 },
    { id: 'bass-ind', presetId: 'bass-ebm-drive', levelDb: 1 },
    { id: 'roll-ind', presetId: 'snare-build-roll' },
    { id: 'stab-ind', presetId: 'stab-ebm-presence', levelDb: 6 },
    { id: 'hat-ind', presetId: 'hat-cold-tick', levelDb: 3 },
  ],
  fxs: [
    { id: 'fx-drive', presetId: 'fx-drive-chop', row: 1 },
    { id: 'fx-hall', presetId: 'fx-hall-space', row: 2 },
    { id: 'fx-bass-muffle', presetId: 'fx-break-muffle', row: 3, label: 'Bass Muffle' },
  ],
  grid: {
    'kick-ind': [DRY, DRY, DRY, OFF, DRY, DRY, DRY],
    'hat-ind': [DRY, DRY, DRY, OFF, DRY, DRY, DRY],
    'rim-ind': [DRY, DRY, DRY, DRY, DRY, DRY, DRY],
    'metal-ind': [OFF, 'fx-drive', 'fx-drive', 'fx-hall', 'fx-drive', 'fx-drive', OFF],
    'bass-ind': ['fx-bass-muffle', 'fx-bass-muffle', DRY, 'fx-bass-muffle', 'fx-bass-muffle', DRY, 'fx-bass-muffle'],
    'stab-ind': [OFF, OFF, OFF, DRY, OFF, DRY, OFF],
    'roll-ind': [OFF, DRY, OFF, OFF, DRY, OFF, OFF],
  },
});

const STARTER_DRUM_KIT = songRig({
  id: 'starter-drum-kit',
  name: 'Starter Drum Kit',
  vibe: 'starter',
  bpm: 132,
  keyLabel: 'F Minor',
  description: 'Locked 909 drum foundation wired across a full song so you can immediately layer acid, sub, and space.',
  rootNote: 'F',
  scale: 'minor',
  swing: 0.14,
  sounds: [
    { id: 'kick-kit', presetId: 'kick-warehouse-909' },
    { id: 'hat-kit', presetId: 'hat-berlin-offbeat' },
    { id: 'clap-kit', presetId: 'clap-industrial-909' },
    { id: 'roll-kit', presetId: 'snare-build-roll' },
    { id: 'rim-kit', presetId: 'rim-minimal-click', levelDb: 3 },
    { id: 'open-kit', presetId: 'hat-dub-sizzle', levelDb: 2 },
  ],
  fxs: [
    { id: 'fx-hat-air', presetId: 'fx-thin-air', row: 1, label: 'Hat Air' },
    { id: 'fx-clap-hall', presetId: 'fx-hall-space', row: 2, label: 'Clap Hall' },
  ],
  grid: {
    'kick-kit': [DRY, DRY, DRY, OFF, DRY, DRY, DRY],
    'hat-kit': [DRY, DRY, DRY, 'fx-hat-air', DRY, DRY, DRY],
    'clap-kit': [OFF, DRY, DRY, 'fx-clap-hall', DRY, DRY, OFF],
    'rim-kit': [DRY, DRY, DRY, DRY, DRY, DRY, DRY],
    'open-kit': [OFF, OFF, OFF, DRY, DRY, DRY, OFF],
    'roll-kit': [OFF, DRY, OFF, OFF, DRY, OFF, OFF],
  },
});

const EMPTY_GUIDED: StarterRigDef = {
  id: 'empty-guided',
  name: 'Empty Guided Canvas',
  vibe: 'starter',
  bpm: 132,
  keyLabel: 'F Minor',
  description: 'Blank 5-stage Techno spine ready to build your live rig from scratch with Smart Guide coaching.',
  build: () =>
    assembleDocument({
      name: 'Empty Guided Canvas',
      bpm: 132,
      rootNote: 'F',
      scale: 'minor',
      swing: 0.12,
      activeStageId: 'intro',
      sounds: [],
      fxs: [],
      edges: [],
      parts: CLASSIC_PARTS,
    }),
};

export const STARTER_RIGS: readonly StarterRigDef[] = [
  BERLIN_WAREHOUSE,
  ACID_PEAK,
  HYPNOTIC_MINIMAL,
  INDUSTRIAL_90S,
  HARDGROOVE_RIG,
  DUB_TECHNO_RIG,
  STARTER_DRUM_KIT,
  EMPTY_GUIDED,
];
