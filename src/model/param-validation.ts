import type { FxNodeType, SoundNodeType } from './schema';

type Rule = (value: unknown) => boolean;
type Rules = Record<string, Rule>;
const range = (min: number, max: number): Rule => (value) =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
const integer = (min: number, max: number): Rule => (value) => Number.isInteger(value) && range(min, max)(value);
const normalized = range(0, 1);
const boolean: Rule = (value) => typeof value === 'boolean';
const oneOf = (...options: readonly unknown[]): Rule => (value) => options.includes(value);
const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const controls = (keys: string): Rules => Object.fromEntries(keys.split(' ').map((key) => [key, normalized]));
const sequence = (step: Rule): Rule => (value) => Array.isArray(value) && value.length <= 64 && value.every(step);
const note: Rule = (value) => object(value) && boolean(value.active) && integer(-64, 64)(value.degree);
const acidNote: Rule = (value) => note(value) && object(value) && boolean(value.accent) && boolean(value.slide);

const SOUND_RULES: Record<SoundNodeType, Rules> = {
  kick: {
    ...controls('punch rumble drive subBlend subDecay pitchPunch rumbleTone'),
    sampleBank: oneOf('t909_bd', 'tind_bd'), sampleIndex: integer(0, 3),
    sidechainTrigger: boolean, steps: sequence(range(0, 2)),
  },
  hihat: {
    ...controls('openness movement brightness closedOpenBlend stereoDrift hpTrim'),
    closedIndex: integer(0, 3), openIndex: integer(0, 2), euclideanEnabled: boolean,
    euclideanHits: integer(0, 16), euclideanSteps: integer(1, 16), euclideanRotate: integer(0, 15),
    steps: sequence(range(0, 2)),
  },
  snare: {
    ...controls('snap space fill bpTone pitch'),
    soundKind: oneOf('clap909', 'indSnare', 'rim', 'metal'), sampleIndex: integer(0, 2),
    autoBuildRoll: boolean, steps: sequence(range(0, 2)),
  },
  acid303: {
    ...controls('tone bite drive envDepth decay slideDensity duckDepth'),
    wave: oneOf('sawtooth', 'square'), octave: oneOf(1, 2, 3), steps: sequence(acidNote),
  },
  subBass: {
    ...controls('weight tone duck subSawBlend decay'),
    groove: oneOf('offbeat', 'rolling16', 'hypnotic'), barTranspose: boolean, steps: sequence(note),
  },
  darkPad: {
    ...controls('darkness space motion attack release detune hpTrim duckDepth'),
    mode: oneOf('drone', 'dubChord', 'warehouseStab'),
    progressionId: oneOf('fm9_drone', 'dub_minor', 'berlin_tension', 'hypnotic_fifth', 'dub_m9'),
    stabHits: integer(1, 8),
  },
};

const FX_RULES: Record<FxNodeType, Rules> = {
  filter: { ...controls('tone resonance autoMove'), mode: oneOf('lowpass', 'highpass', 'bandpass') },
  filterRiser: { shape: oneOf('openUp', 'closeDown', 'tensionRise'), startHz: range(20, 20_000), endHz: range(20, 20_000), noiseLift: normalized },
  rumble: { ...controls('subLevel roomSize tone'), dryPass: boolean },
  tapeDelay: { ...controls('echoes mix darkness'), sync: oneOf('3/16', '1/8', '1/4', '3/8') },
  hallSpace: { ...controls('size mix'), lowCutHz: range(20, 20_000) },
  driveChop: { ...controls('grit mix'), chop: oneOf('off', '8th', '16th', 'stutter') },
};

/** Boundary checks before a JSON/share-link set reaches React, the compiler or WebAudio. */
export function parameterError(kind: 'sound' | 'fx', type: SoundNodeType | FxNodeType, params: Record<string, unknown>): string | null {
  const rules = kind === 'sound' ? SOUND_RULES[type as SoundNodeType] : FX_RULES[type as FxNodeType];
  for (const [key, check] of Object.entries(rules)) {
    if (!check(params[key])) return `Invalid or missing ${type} parameter: ${key}`;
  }
  if (type === 'kick' && params.sampleBank === 'tind_bd' && (params.sampleIndex as number) > 1) return 'Industrial kick sample index is out of range';
  if (type === 'snare' && params.soundKind !== 'indSnare' && (params.sampleIndex as number) > 1) return 'Snare sample index is out of range';
  return null;
}
