import type { FxNodeType, SoundNodeType } from '../../model/schema';
import { logKnobScale, type KnobScale } from './knob-scale';

/**
 * Every label here is shown to players. Musical words only: no Strudel code and no DSP jargon.
 */

export interface KnobDef {
  kind: 'knob';
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  format?: (value: number) => string;
  /** Set when the slider shows 0-100 and maps it to a wider real range. */
  scale?: KnobScale;
}

export interface ToggleDef {
  kind: 'toggle';
  key: string;
  label: string;
}

export interface ChoiceDef {
  kind: 'choice';
  key: string;
  label: string;
  options: readonly { value: string | number; label: string }[];
  /** Extra params to reset when the choice changes (for example the sample variant). */
  resetPatch?: Record<string, unknown>;
}

export type ControlDef = KnobDef | ToggleDef | ChoiceDef;

const percent = (value: number): string => String(Math.round(value * 100));


function knob(key: string, label: string): KnobDef {
  return { kind: 'knob', key, label, min: 0, max: 1, step: 0.01, format: percent };
}

function wholeKnob(key: string, label: string, min: number, max: number): KnobDef {
  return { kind: 'knob', key, label, min, max, step: 1, format: (v) => String(Math.round(v)) };
}

/** A 0-100 knob over a wide real range (see knob-scale). The real numbers never show. */
function positionKnob(key: string, label: string, min: number, max: number): KnobDef {
  const scale = logKnobScale(min, max);
  return { kind: 'knob', key, label, min, max, step: 1, scale, format: (v) => String(Math.round(scale.toPosition(v))) };
}

function toggle(key: string, label: string): ToggleDef {
  return { kind: 'toggle', key, label };
}

export const COMPACT_KNOBS: Record<SoundNodeType, readonly KnobDef[]> = {
  kick: [knob('punch', 'Punch'), knob('rumble', 'Rumble'), knob('drive', 'Drive')],
  hihat: [knob('openness', 'Openness'), knob('movement', 'Movement'), knob('brightness', 'Brightness')],
  snare: [knob('snap', 'Snap'), knob('space', 'Space'), knob('fill', 'Fill')],
  acid303: [knob('tone', 'Tone'), knob('bite', 'Bite'), knob('drive', 'Drive')],
  subBass: [knob('weight', 'Weight'), knob('tone', 'Tone'), knob('duck', 'Duck')],
  darkPad: [knob('darkness', 'Darkness'), knob('space', 'Space'), knob('motion', 'Motion')],
};

export const COMPACT_KNOB_LABELS: Record<SoundNodeType, readonly string[]> = {
  kick: COMPACT_KNOBS.kick.map((k) => k.label),
  hihat: COMPACT_KNOBS.hihat.map((k) => k.label),
  snare: COMPACT_KNOBS.snare.map((k) => k.label),
  acid303: COMPACT_KNOBS.acid303.map((k) => k.label),
  subBass: COMPACT_KNOBS.subBass.map((k) => k.label),
  darkPad: COMPACT_KNOBS.darkPad.map((k) => k.label),
};

export const DEEP_CONTROLS: Record<SoundNodeType, readonly ControlDef[]> = {
  kick: [
    {
      kind: 'choice',
      key: 'sampleBank',
      label: 'Body',
      options: [
        { value: 't909_bd', label: '909' },
        { value: 'tind_bd', label: 'Industrial' },
      ],
      resetPatch: { sampleIndex: 0 },
    },
    knob('subBlend', 'Sub Blend'),
    knob('subDecay', 'Sub Tail'),
    knob('pitchPunch', 'Pitch Punch'),
    knob('rumbleTone', 'Rumble Tone'),
    toggle('sidechainTrigger', 'Ducks Others'),
  ],
  hihat: [
    knob('closedOpenBlend', 'Closed / Open'),
    knob('stereoDrift', 'Stereo Drift'),
    knob('hpTrim', 'Thin Out'),
    toggle('euclideanEnabled', 'Auto Pattern'),
    wholeKnob('euclideanHits', 'Hits', 1, 16),
    wholeKnob('euclideanSteps', 'Length', 4, 16),
    wholeKnob('euclideanRotate', 'Shift', 0, 15),
  ],
  snare: [
    {
      kind: 'choice',
      key: 'soundKind',
      label: 'Sound',
      options: [
        { value: 'clap909', label: 'Clap' },
        { value: 'indSnare', label: 'Snare' },
        { value: 'rim', label: 'Rim' },
        { value: 'metal', label: 'Metal' },
      ],
      resetPatch: { sampleIndex: 0 },
    },
    knob('bpTone', 'Body'),
    knob('pitch', 'Pitch'),
    toggle('autoBuildRoll', 'Build Roll'),
  ],
  acid303: [
    {
      kind: 'choice',
      key: 'wave',
      label: 'Wave',
      options: [
        { value: 'sawtooth', label: 'Saw' },
        { value: 'square', label: 'Square' },
      ],
    },
    {
      kind: 'choice',
      key: 'octave',
      label: 'Octave',
      options: [
        { value: 1, label: 'Low' },
        { value: 2, label: 'Mid' },
        { value: 3, label: 'High' },
      ],
    },
    knob('envDepth', 'Sweep'),
    knob('decay', 'Tail'),
    knob('slideDensity', 'Glide'),
    knob('duckDepth', 'Duck'),
  ],
  subBass: [
    {
      kind: 'choice',
      key: 'groove',
      label: 'Groove',
      options: [
        { value: 'offbeat', label: 'Offbeat' },
        { value: 'rolling16', label: 'Rolling' },
        { value: 'hypnotic', label: 'Hypnotic' },
      ],
    },
    knob('subSawBlend', 'Grit'),
    knob('decay', 'Tail'),
    toggle('barTranspose', 'Walk'),
  ],
  darkPad: [
    {
      kind: 'choice',
      key: 'mode',
      label: 'Mode',
      options: [
        { value: 'drone', label: 'Drone' },
        { value: 'dubChord', label: 'Dub Chord' },
        { value: 'warehouseStab', label: 'Stab' },
      ],
    },
    {
      kind: 'choice',
      key: 'progressionId',
      label: 'Chords',
      options: [
        { value: 'fm9_drone', label: 'Deep Drone' },
        { value: 'dub_minor', label: 'Dub Minor' },
        { value: 'dub_m9', label: 'Dub Minor 9' },
        { value: 'berlin_tension', label: 'Berlin Tension' },
        { value: 'hypnotic_fifth', label: 'Hypnotic Fifth' },
      ],
    },
    knob('attack', 'Fade In'),
    knob('release', 'Fade Out'),
    wholeKnob('stabHits', 'Stab Hits', 1, 8),
    knob('detune', 'Width'),
    knob('hpTrim', 'Thin Out'),
    knob('duckDepth', 'Duck'),
  ],
};

export interface FxCardDef {
  badge: string;
  choice?: ChoiceDef;
  knobs: readonly KnobDef[];
}

export const FX_CONTROLS: Record<FxNodeType, FxCardDef> = {
  filter: {
    badge: 'FX',
    choice: {
      kind: 'choice',
      key: 'mode',
      label: 'Colour',
      options: [
        { value: 'lowpass', label: 'Dark' },
        { value: 'highpass', label: 'Thin' },
        { value: 'bandpass', label: 'Focus' },
      ],
    },
    knobs: [knob('tone', 'Tone'), knob('resonance', 'Edge'), knob('autoMove', 'Movement')],
  },
  filterRiser: {
    badge: 'BUILD',
    choice: {
      kind: 'choice',
      key: 'shape',
      label: 'Shape',
      options: [
        { value: 'openUp', label: 'Open Up' },
        { value: 'closeDown', label: 'Close Down' },
        { value: 'tensionRise', label: 'Tension Rise' },
      ],
    },
    knobs: [
      positionKnob('startHz', 'Start', 60, 2000),
      positionKnob('endHz', 'Open To', 1000, 16000),
      knob('noiseLift', 'Whoosh'),
    ],
  },
  rumble: {
    badge: 'FX',
    knobs: [knob('subLevel', 'Sub'), knob('roomSize', 'Room'), knob('tone', 'Tone')],
  },
  tapeDelay: {
    badge: 'FX',
    choice: {
      kind: 'choice',
      key: 'sync',
      label: 'Timing',
      options: [
        { value: '3/16', label: 'Dotted 1/8' },
        { value: '1/8', label: '1/8' },
        { value: '1/4', label: '1/4' },
        { value: '3/8', label: 'Dotted 1/4' },
      ],
    },
    knobs: [knob('echoes', 'Echo'), knob('mix', 'Mix'), knob('darkness', 'Darkness')],
  },
  hallSpace: {
    badge: 'FX',
    knobs: [
      knob('size', 'Size'),
      knob('mix', 'Mix'),
      positionKnob('lowCutHz', 'Clean Lows', 40, 800),
    ],
  },
  driveChop: {
    badge: 'FX',
    choice: {
      kind: 'choice',
      key: 'chop',
      label: 'Chop',
      options: [
        { value: 'off', label: 'Off' },
        { value: '8th', label: '1/8' },
        { value: '16th', label: '1/16' },
        { value: 'stutter', label: 'Stutter' },
      ],
    },
    knobs: [knob('grit', 'Grit'), knob('mix', 'Mix')],
  },
};

/** Drawer tags per musical role, in the words a musician uses (same words as role-colors.ts). */
export const ROLE_BADGES: Record<string, string> = {
  pulse: 'KICK',
  top: 'HATS',
  perc: 'PERC',
  bass: 'BASS',
  space: 'PAD',
};
