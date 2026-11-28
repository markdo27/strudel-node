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
  playModeGroup: 'Play mode',
  loopStage: 'LOOP STAGE',
  loopStageTitle: 'Keep looping the stage you picked',
  flowSong: 'FLOW SONG',
  flowSongTitle: 'Play the stages one after another like a full track',
  historyGroup: 'History',
  undo: 'UNDO',
  undoTitle: 'Undo (Ctrl+Z)',
  redo: 'REDO',
  redoTitle: 'Redo (Ctrl+Shift+Z)',
  rigPicker: 'Starter set',
  rigPickerTitle: 'Load a starter set',
  mySet: 'My set',
  clockIdle: (stage: string) => `${stage} - READY`,
  clockPlaying: (stage: string, bar: string, bars: string) => `${stage} - BAR ${bar} / ${bars}`,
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
  inspire: 'Inspire',
  inspireTitle: 'Inspire: try a fresh variation',
  deep: 'Deep',
  deepTitle: 'Show every control',
  customSound: 'Custom sound',
  sustained: 'Sustained',
  preset: (sound: string) => `${sound} preset`,
  pattern: (sound: string) => `${sound} pattern`,
  step: (row: string, index: number) => `${row} step ${index}`,
} as const;

export const DEEP_PANEL_LABELS = {
  head: 'Deep Controls',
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
  hot: 'HOT',
  live: 'LIVE',
  idle: 'IDLE',
  volume: 'Volume',
  sidechain: (on: boolean) => `SIDECHAIN: ${on ? 'ON' : 'OFF'}`,
  sidechainTitle: 'Let the kick push the other sounds down so it always cuts through',
  chain: 'SMOOTH + SAFE',
  chainTitle: 'Smooths the whole mix and keeps it from getting too loud',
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
  fitViewTitle: 'Show the whole set',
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
  poweredBy: 'Powered by',
  engine: 'Strudel',
  license: '(AGPL-3.0) -',
  source: 'Source code',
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
} as const;
