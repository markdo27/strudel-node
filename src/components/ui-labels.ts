import { PROJECT_LABELS, SELECTION_LABELS, TOUR_LABELS, WIRING_LABELS } from './onboarding-labels';
import { LEVEL_LABELS, PART_STRIP_LABELS, TRACKS_LABELS, VIEW_LABELS } from './tracks/tracks-labels';
import { SHORTCUT_LABELS } from './shortcuts/shortcut-labels';
import { NEW_SONG_LABELS } from '../store/new-song';

import type { ScaleName } from '../model/schema';
import { BPM_SUGGESTED_MAX, BPM_SUGGESTED_MIN } from '../model/tempo';

/**
 * Every fixed word the studio shows outside the knob definitions (see nodes/knob-defs).
 * Plain musical language only: no Strudel code and no DSP jargon. A unit test scans all of it.
 */

export const TRANSPORT_LABELS = {
  brand: 'STRUDEL NODE',
  play: 'PLAY',
  stop: 'STOP',
  loading: 'LOADING',
  playTitle: 'Play (Space)',
  stopTitle: 'Stop (Space)',
  paused: 'Audio paused',
  pausedTitle: 'Audio paused, click to resume',
  playModeGroup: 'Play mode',
  loop: 'LOOP',
  loopTitle: 'Keep looping the part you picked',
  song: 'SONG',
  songTitle: 'Play the parts one after another like a full track',
  historyGroup: 'History',
  undo: 'Undo',
  undoTitle: 'Undo (Ctrl+Z)',
  redo: 'Redo',
  redoTitle: 'Redo (Ctrl+Shift+Z)',
  mySet: 'My set',
  clockTitle: 'Where the song is: bar, beat and step on top, then the part and its bar',
  clockIdlePosition: '---.-.-',
  clockPosition: (bar: string, beat: number, step: number) => `${bar}.${beat}.${step}`,
  clockIdle: (stage: string, bars: number) => `${stage} · ${bars} BARS`,
  clockPlaying: (stage: string, bar: string, bars: string) => `${stage} · ${bar}/${bars}`,
  meter: 'Output level',
  meterTitle: 'Output level, left and right. The thin tick holds the last peak',
  meterLeft: 'L',
  meterRight: 'R',
} as const;

export const TEMPO_LABELS = {
  title: `Tempo in beats per minute. ${BPM_SUGGESTED_MIN}-${BPM_SUGGESTED_MAX} suits most techno`,
  slower: 'Slower',
  slowerGlyph: '-',
  faster: 'Faster',
  fasterGlyph: '+',
  input: 'Tempo (BPM)',
  unit: 'BPM',
  keyTitle: 'Key of the set',
  keyUnit: 'KEY',
  rootNote: 'Root note',
  scale: 'Scale',
  swingTitle: 'Push every second hi-hat late for more groove',
  swingUnit: 'SWING',
  swingValue: (percent: number) => `SWING ${percent}%`,
  swingShort: (percent: number) => `SW ${percent}%`,
  swingPanel: 'Swing amount',
  swing: 'Swing',
} as const;

export const SCALE_LABELS: Record<ScaleName, string> = {
  minor: 'Minor',
  phrygian: 'Phrygian',
  dorian: 'Dorian',
  harmonicMinor: 'Harmonic Minor',
};

export const SOUND_CARD_LABELS = {
  mute: 'M',
  muteTitle: 'Mute',
  solo: 'S',
  soloTitle: 'Solo',
  inspire: 'Vary',
  inspireTitle: 'Vary: try a fresh take on this sound',
  deep: 'More',
  deepTitle: 'More: show every control',
  customSound: 'Custom sound',
  sustained: 'Sustained',
  preset: (sound: string) => `${sound} preset`,
  pattern: (sound: string) => `${sound} pattern`,
  step: (row: string, index: number) => `${row} step ${index}`,
} as const;

export const DEEP_PANEL_LABELS = {
  head: 'More controls',
  note: 'Note',
  accent: 'Accent',
  slide: 'Slide',
  on: 'ON',
  off: 'OFF',
} as const;

export const FX_CARD_LABELS = {
  shared: 'SHARED',
  sharedTitle: 'This FX feeds more than one stage',
  off: 'Off',
  offTitle: 'Turn this FX off and let the sound pass through untouched',
  offActiveTitle: 'This FX is off, so the sound passes through untouched. Click to turn it back on',
} as const;

export const MASTER_LABELS = {
  title: 'MASTER OUT',
  hot: 'LOUD',
  live: 'PLAYING',
  idle: 'READY',
  volume: 'Volume',
  sidechain: (on: boolean) => `SIDECHAIN: ${on ? 'ON' : 'OFF'}`,
  sidechainTitle: 'Let the kick push the other sounds down so it always cuts through',
  chain: 'Limiter on',
  chainTitle: 'The limiter keeps the whole mix from getting too loud',
} as const;

export const STAGE_LABELS = {
  cardTitle: 'Click to play this part of the set',
  next: 'NEXT',
  bars: (bars: number) => `${bars} BARS`,
  barsSelect: (stage: string) => `${stage} length in bars`,
  energy: (level: number, max: number) => `Energy ${level} of ${max}`,
  missingRole: (role: string) => `+ ${role}?`,
  empty: 'empty',
} as const;

export const ADD_STAGE_LABELS = {
  open: '+ STAGE',
  openTitle: 'Add a new part to your set',
  defaultName: 'DROP 2',
  name: 'New stage name',
  bars: 'New stage length in bars',
  add: 'ADD',
  cancel: 'CANCEL',
  needsName: 'Give the new stage a name first.',
} as const;

export const CANVAS_LABELS = {
  fitView: 'FIT VIEW',
  fitViewTitle: 'Frame the set at a size you can read. Pinch or Ctrl+scroll to zoom out further',
  empty: 'Add a kick from the list on the left. It shows up here as a card you can shape.',
  emptyArrow: '←',
} as const;

export const TOAST_LABELS = {
  error: 'ERROR',
  dismiss: 'Dismiss message',
  close: 'x',
} as const;

export const NOTICE_LABELS = {
  title: 'Desktop recommended',
  body: (minWidth: number) =>
    `Strudel Node Studio is a patching canvas built for a laptop or desktop screen at least ${minWidth}px wide. ` +
    'Open it on a bigger screen, or widen this window, for the full studio.',
  continue: 'Continue anyway',
} as const;

export const FOOTER_LABELS = {
  region: 'Status line',
  credits: 'Credits and source',
  engine: 'Strudel',
  engineTitle: 'The sound engine this studio runs on',
  license: 'AGPL-3.0',
  licenseTitle: 'Free software licence: the source stays open',
  source: 'Source code',
  sourceTitle: 'Read or copy the source of this studio',
  canvasLibrary: 'React Flow',
  canvasTitle: 'The canvas library behind SOUND',
} as const;

export const ABOUT_LABELS = {
  menuItem: 'About and credits',
  menuItemTitle: 'Who made this, the licence and the source code',
  title: 'About Strudel Node',
  body: 'A studio for live techno sets. It is free software under the AGPL-3.0 licence, so the source code is always one click away.',
  creditsHead: 'Built on',
  engine: 'Strudel, the sound engine',
  canvas: 'React Flow, the SOUND canvas',
  source: 'Source code',
  license: 'AGPL-3.0 licence',
  close: 'Close',
  closeTitle: 'Close (Esc)',
} as const;

export const DRAWER_LABELS = {
  region: 'Preset drawer',
  heading: 'PRESETS',
  forStage: (stage: string) => `FOR: ${stage}`,
  forStageTitle: 'Suggestions and + Add follow the stage you are working on',
  forSoundTitle: 'Effects go right after this sound. Select another card to change it.',
  tabsGroup: 'Preset types',
  tabs: {
    suggested: 'Suggested',
    drums: 'Drums',
    synth: 'Synth',
    fx: 'FX',
    kits: 'Kits',
  },
  tabTitles: {
    suggested: 'What this part still needs',
    drums: 'Drums and percussion',
    synth: 'Bass, leads and pads',
    fx: 'Effects and motion',
    kits: 'Kits of cards and transitions',
  },
  add: '+',
  addTo: (stage: string) => `+ Add to ${stage}`,
  addTitle: (stage: string) => `Put this on the canvas, wired into ${stage}`,
  addFxTo: (sound: string) => `+ Add to ${sound}`,
  addFxTitle: (sound: string) => `Put this effect right after ${sound}, in every part it plays in`,
  preview: '▶',
  previewLabel: (name: string) => `Preview ${name}`,
  previewTitle: 'Hear one bar of this sound',
  previewKitTitle: 'Hear one bar of the first sound in this kit',
  previewFxTitle: 'Effects shape other sounds: drop one onto a cable to hear it',
  previewFailed: 'The preview could not play. Try Play first, then preview again.',
  stopPreview: '■',
  stopPreviewLabel: (name: string) => `Stop the preview of ${name}`,
  stopPreviewTitle: 'Playing one bar. Click to stop',
  loadingPreviewTitle: 'Getting the sound ready. Click to cancel',
  fxTag: 'FX',
  kitTag: 'KIT',
  kitCards: (count: number) => `${count} cards`,
  collapse: '‹',
  collapseTitle: 'Hide the preset drawer',
  expand: '›',
  expandTitle: 'Show the preset drawer',
  dragHint: 'Drag a card onto the canvas.',
  dragHintFx: 'Drop an FX card onto a cable.',
  empty: 'Nothing to suggest for this stage yet. Try another tab.',
  searchLabel: 'Search presets',
  searchPlaceholder: 'Search sounds',
  searchKey: '/',
  searchTitle: 'Type a name or a part like kick, bass or pad. Esc clears',
  clearSearch: 'x',
  clearSearchTitle: 'Clear the search (Esc)',
  matches: (count: number) => (count === 1 ? '1 match in all presets' : `${count} matches in all presets`),
  matchesIn: (count: number, tab: string) => (count === 1 ? `1 match in ${tab}` : `${count} matches in ${tab}`),
  noMatch: (query: string) => `Nothing matches "${query}".`,
  noMatchTip: 'Try a part like kick, hats, bass or pad.',
  searchEverywhere: (count: number) => `Show ${count} in all presets`,
  clearSearchButton: 'Clear search',
  groups: {
    kick: 'Kicks',
    hats: 'Hats',
    perc: 'Percussion',
    bass: 'Bass',
    acid: 'Acid',
    pad: 'Pads',
    stab: 'Stabs',
    fx: 'Effects',
    kit: 'Kits',
  },
  noStage: '-',
} as const;

export const GUIDE_LABELS = {
  region: 'Smart guide',
  tag: (stage: string) => `GUIDE - ${stage}`,
  dismiss: 'x',
  dismissTitle: 'Hide this tip until there is a new one',
} as const;

export const EXPORT_LABELS = {
  open: 'EXPORT',
  openRecording: 'EXPORT - REC',
  openTitle: 'Save, share, record or export your set',
  title: 'Save, share and export',
  close: 'x',
  closeTitle: 'Close (Esc)',
  fileHead: 'Save file',
  fileNote: 'Keep your set as a .json file and open it again later.',
  saveFile: 'Save as file',
  openFile: 'Open a file',
  fileInput: 'Set file to open',
  fileTooLarge: 'That set file is too large. Choose a file smaller than 4 MB.',
  badFile: 'That file could not be read. Pick a .json set file saved from Strudel Node.',
  wrongFile: 'That file is not a Strudel Node set. Your current set is unchanged.',
  loaded: (name: string) => `Opened ${name}. Undo brings your previous set back.`,
  shareHead: 'Share link',
  shareNote: 'The whole set lives inside the link. Anyone who opens it gets this exact set.',
  share: 'Copy share link',
  shareField: 'Share link',
  copied: 'Link copied to the clipboard.',
  copyFallback: 'Copy the link above by hand (Ctrl+C).',
  linkTooBig: 'This set is too big for a link. Save it as a file instead.',
  recordHead: 'Record .wav',
  recordNote: 'Records exactly what you hear from the master output while the set plays.',
  record: 'Record',
  recordTitle: 'Start recording what you hear',
  stopRecord: 'Stop recording',
  pressPlay: 'Press Play first, then record what you hear.',
  playForRecord: 'Play',
  playForRecordTitle: 'Start the set here, then press Record',
  recordingNow: 'Recording',
  elapsed: (time: string) => `REC ${time}`,
  take: (time: string) => `Take ready: ${time}`,
  emptyTake: 'Nothing was captured. Let it play a little longer and record again.',
  downloadWav: 'Download .wav',
  producersHead: 'For producers',
  producersNote: 'Take the set into a music app: stems, MIDI and the pattern code.',
  abletonHead: 'Ableton Live 12',
  abletonNote: 'Audio stems, MIDI and song markers, ready for Ableton Live 12.',
  abletonPause: 'Export pauses playback. Press Play to jam again.',
  bakeSidechain: 'Bake sidechain ducking into stems',
  includeMaster: 'Include Master Mix (-14 LUFS)',
  exportZip: 'Export Ableton Live 12 Project (.zip)',
  notYet: 'Ableton export arrives in the next build',
  steps: {
    prepare: 'Getting the set ready',
    render: 'Rendering stems',
    master: 'Mixing the master',
    midi: 'Writing MIDI',
    package: 'Packing the project',
  },
  progress: 'Export progress',
  percent: (value: number) => `${value}%`,
  cancel: 'Cancel',
  cancelled: 'Export cancelled. Nothing was saved.',
  done: (file: string) => `Downloaded ${file}`,
  failed: 'The export stopped before it finished.',
  patternToggle: 'Copy Strudel Pattern',
  patternNote: 'Advanced: the whole song as Strudel patterns. Live effects and the master sound are not included.',
  patternField: 'Strudel Pattern for the whole song',
  copyPattern: 'Copy code',
  patternCopied: 'Code copied.',
  patternFallback: 'Select the code above and copy it by hand.',
  foldOpen: '-',
  foldClosed: '+',
} as const;

export const BOOT_LABELS = {
  badLinkSaved: 'That share link could not be opened, so your last saved set is back.',
  badLinkStarter: 'That share link could not be opened, so the Berlin Warehouse starter set is loaded.',
  savedUnreadable: 'Your saved set could not be read, so a starter set opened. A copy of the old one is kept in this browser.',
  autosaveFailed: 'Could not save your set in this browser (storage may be full). Open EXPORT and use Save as file to keep it.',
} as const;

export const CRASH_LABELS = {
  title: 'Something went wrong',
  body: 'The studio hit a problem it could not fix on its own. Your set is saved in this browser as you work.',
  reload: 'Reload from last save',
  download: 'Download my set',
} as const;

/** Every label group, for the plain-language test. */
export const ALL_UI_LABELS = {
  TRANSPORT_LABELS,
  TEMPO_LABELS,
  SCALE_LABELS,
  SOUND_CARD_LABELS,
  DEEP_PANEL_LABELS,
  FX_CARD_LABELS,
  MASTER_LABELS,
  STAGE_LABELS,
  ADD_STAGE_LABELS,
  CANVAS_LABELS,
  TOAST_LABELS,
  NOTICE_LABELS,
  FOOTER_LABELS,
  ABOUT_LABELS,
  DRAWER_LABELS,
  GUIDE_LABELS,
  EXPORT_LABELS,
  BOOT_LABELS,
  CRASH_LABELS,
  NEW_SONG_LABELS,
  SELECTION_LABELS,
  PROJECT_LABELS,
  WIRING_LABELS,
  TOUR_LABELS,
  VIEW_LABELS,
  TRACKS_LABELS,
  LEVEL_LABELS,
  PART_STRIP_LABELS,
  SHORTCUT_LABELS,
} as const;
