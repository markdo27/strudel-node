import { DRY, OFF, songRig } from './rig-builders';

/*
 * Two more sets on the same seven-part song as the core four (see SONG_PARTS for the order of
 * the grid columns). Both lean on the newer presets, so each one sounds like its own scene.
 */

/** Loop-driven hardgroove: a punchy kick, a busy rim loop and a five-hit chord jab as the thread. */
export const HARDGROOVE_RIG = songRig({
  id: 'hardgroove-drive',
  name: 'Hardgroove Drive',
  vibe: 'warehouse',
  bpm: 136,
  keyLabel: 'G Minor',
  description: 'Short punchy kick, swung shuffle hats, a rattling rim loop and a looping chord jab that climbs through two drops.',
  rootNote: 'G',
  scale: 'minor',
  swing: 0.16,
  masterGain: 0.85,
  sounds: [
    { id: 'kick-hg', presetId: 'kick-hardgroove-punch', levelDb: -6 },
    { id: 'hat-hg', presetId: 'hat-hardgroove-shuffle', levelDb: 2 },
    { id: 'rim-hg', presetId: 'perc-hardgroove-rim', levelDb: 4 },
    { id: 'clap-hg', presetId: 'clap-industrial-909', levelDb: 2 },
    { id: 'bass-hg', presetId: 'bass-hardgroove-bounce', levelDb: -1 },
    { id: 'jab-hg', presetId: 'stab-hardgroove-jab', levelDb: 5 },
    { id: 'fog-hg', presetId: 'pad-iron-fog', levelDb: 3 },
    { id: 'roll-hg', presetId: 'snare-long-roll' },
  ],
  fxs: [
    { id: 'fx-rim-room', presetId: 'fx-concrete-room', row: 2, label: 'Rim Room' },
    { id: 'fx-bass-muffle', presetId: 'fx-break-muffle', row: 4, label: 'Bass Muffle' },
    { id: 'fx-jab-muffle', presetId: 'fx-break-muffle', row: 5, label: 'Jab Muffle' },
    { id: 'fx-jab-riser', presetId: 'fx-tension-sweep', row: 5, column: 1, label: 'Jab Riser' },
    { id: 'fx-jab-echo', presetId: 'fx-dotted-bounce', row: 6, column: 1, label: 'Jab Echo' },
  ],
  grid: {
    //       INTRO BUILD MAIN BREAK BUILD 2 MAIN 2 OUTRO
    'kick-hg': [DRY, DRY, DRY, OFF, DRY, DRY, DRY],
    'hat-hg': [DRY, DRY, DRY, OFF, DRY, DRY, DRY],
    'rim-hg': [DRY, DRY, DRY, 'fx-rim-room', DRY, DRY, DRY],
    'clap-hg': [OFF, DRY, DRY, OFF, DRY, DRY, OFF],
    'bass-hg': [OFF, OFF, DRY, 'fx-bass-muffle', OFF, DRY, OFF],
    'jab-hg': ['fx-jab-muffle', 'fx-jab-riser', DRY, 'fx-jab-muffle', 'fx-jab-riser', 'fx-jab-echo', 'fx-jab-muffle'],
    'fog-hg': [OFF, OFF, OFF, DRY, DRY, DRY, OFF],
    'roll-hg': [OFF, DRY, OFF, OFF, DRY, OFF, OFF],
  },
});

/** Deep dub techno: a round kick, one chord hit a bar that the echo turns into the groove. */
export const DUB_TECHNO_RIG = songRig({
  id: 'dub-techno-deep',
  name: 'Deep Dub Techno',
  vibe: 'minimal',
  bpm: 122,
  keyLabel: 'E Minor',
  description: 'Round deep kick, drifting open hats and a lone chord hit echoing for bars over a slow minor ninth wash.',
  rootNote: 'E',
  scale: 'minor',
  swing: 0.12,
  masterGain: 1.2,
  sounds: [
    { id: 'kick-dub', presetId: 'kick-dub-deep', levelDb: -5 },
    { id: 'hat-dub', presetId: 'hat-dub-sizzle', levelDb: 3 },
    { id: 'rim-dub', presetId: 'rim-minimal-click', levelDb: 4 },
    { id: 'sub-dub', presetId: 'bass-dub-throb', levelDb: -1 },
    { id: 'hit-dub', presetId: 'stab-lone-dub-hit', levelDb: 6 },
    { id: 'wash-dub', presetId: 'pad-dub-wash', levelDb: 4 },
    { id: 'clap-dub', presetId: 'clap-dub-space', levelDb: 2 },
    { id: 'roll-dub', presetId: 'snare-build-roll', levelDb: -4 },
  ],
  fxs: [
    { id: 'fx-soft-rumble', presetId: 'fx-soft-rumble', row: 0 },
    { id: 'fx-hat-air', presetId: 'fx-thin-air', row: 1, label: 'Hat Air' },
    { id: 'fx-hit-echo', presetId: 'fx-dub-quarter-echo', row: 4, label: 'Chord Echo' },
    { id: 'fx-hit-muffle', presetId: 'fx-break-muffle', row: 4, column: 1, label: 'Chord Muffle' },
    { id: 'fx-hit-riser', presetId: 'fx-filter-riser', row: 3, column: 1, label: 'Chord Riser' },
    { id: 'fx-wash-space', presetId: 'fx-bunker-cathedral', row: 5 },
  ],
  grid: {
    'kick-dub': [DRY, DRY, 'fx-soft-rumble', OFF, DRY, 'fx-soft-rumble', DRY],
    'hat-dub': [DRY, DRY, DRY, 'fx-hat-air', DRY, DRY, DRY],
    'rim-dub': [DRY, DRY, DRY, DRY, DRY, DRY, DRY],
    'sub-dub': [OFF, OFF, DRY, OFF, OFF, DRY, OFF],
    'hit-dub': ['fx-hit-muffle', 'fx-hit-riser', 'fx-hit-echo', 'fx-hit-echo', 'fx-hit-riser', 'fx-hit-echo', 'fx-hit-muffle'],
    'wash-dub': [OFF, OFF, OFF, 'fx-wash-space', 'fx-wash-space', 'fx-wash-space', OFF],
    'clap-dub': [OFF, DRY, DRY, OFF, DRY, DRY, OFF],
    'roll-dub': [OFF, DRY, OFF, OFF, DRY, OFF, OFF],
  },
});
