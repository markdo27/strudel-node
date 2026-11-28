import type {
  Acid303Params,
  Acid303Step,
  DarkPadParams,
  FxNode,
  FxNodeType,
  HiHatParams,
  KickParams,
  MusicalRole,
  SnareParams,
  SoundNode,
  SoundNodeType,
  SubBassParams,
  SubBassStep,
} from '../model/schema';
import { SOUND_TYPE_TO_ROLE } from '../model/schema';

export type TechnoVibe = 'warehouse' | 'acid' | 'minimal' | 'industrial';

export interface SoundPresetDef {
  id: string;
  kind: 'sound';
  soundType: SoundNodeType;
  role: MusicalRole;
  vibe: TechnoVibe;
  name: string;
  description: string;
  params: SoundNode['params'];
}

export interface FxPresetDef {
  id: string;
  kind: 'fx';
  fxType: FxNodeType;
  vibe: TechnoVibe;
  name: string;
  description: string;
  params: FxNode['params'];
}

export type NodePresetDef = SoundPresetDef | FxPresetDef;

function makeAcidSteps(
  pattern: readonly { step: number; degree: number; accent?: boolean; slide?: boolean }[],
): Acid303Step[] {
  const byStep = new Map(pattern.map((item) => [item.step, item]));
  return Array.from({ length: 16 }, (_, idx) => {
    const entry = byStep.get(idx);
    if (!entry) {
      return { active: false, degree: 0, accent: false, slide: false };
    }
    return {
      active: true,
      degree: entry.degree,
      accent: Boolean(entry.accent),
      slide: Boolean(entry.slide),
    };
  });
}

function makeSubSteps(
  activeMap: readonly { step: number; degree: number }[],
): SubBassStep[] {
  const byStep = new Map(activeMap.map((item) => [item.step, item.degree]));
  return Array.from({ length: 16 }, (_, idx) => {
    const deg = byStep.get(idx);
    return {
      active: deg !== undefined,
      degree: deg ?? 0,
    };
  });
}

function kickPreset(
  id: string,
  vibe: TechnoVibe,
  name: string,
  description: string,
  params: KickParams,
): SoundPresetDef {
  return { id, kind: 'sound', soundType: 'kick', role: SOUND_TYPE_TO_ROLE.kick, vibe, name, description, params };
}

function hatPreset(
  id: string,
  vibe: TechnoVibe,
  name: string,
  description: string,
  params: HiHatParams,
): SoundPresetDef {
  return { id, kind: 'sound', soundType: 'hihat', role: SOUND_TYPE_TO_ROLE.hihat, vibe, name, description, params };
}

function snarePreset(
  id: string,
  vibe: TechnoVibe,
  name: string,
  description: string,
  params: SnareParams,
): SoundPresetDef {
  return { id, kind: 'sound', soundType: 'snare', role: SOUND_TYPE_TO_ROLE.snare, vibe, name, description, params };
}

function acidPreset(
  id: string,
  vibe: TechnoVibe,
  name: string,
  description: string,
  params: Acid303Params,
): SoundPresetDef {
  return { id, kind: 'sound', soundType: 'acid303', role: SOUND_TYPE_TO_ROLE.acid303, vibe, name, description, params };
}

function subPreset(
  id: string,
  vibe: TechnoVibe,
  name: string,
  description: string,
  params: SubBassParams,
): SoundPresetDef {
  return { id, kind: 'sound', soundType: 'subBass', role: SOUND_TYPE_TO_ROLE.subBass, vibe, name, description, params };
}

function padPreset(
  id: string,
  vibe: TechnoVibe,
  name: string,
  description: string,
  params: DarkPadParams,
): SoundPresetDef {
  return { id, kind: 'sound', soundType: 'darkPad', role: SOUND_TYPE_TO_ROLE.darkPad, vibe, name, description, params };
}

function fxPreset<T extends FxNodeType>(
  id: string,
  fxType: T,
  vibe: TechnoVibe,
  name: string,
  description: string,
  params: Extract<FxNode, { fxType: T }>['params'],
): FxPresetDef {
  return { id, kind: 'fx', fxType, vibe, name, description, params };
}

export const SOUND_PRESETS: readonly NodePresetDef[] = [
  // Kicks (3)
  kickPreset(
    'kick-warehouse-909',
    'warehouse',
    'Warehouse 909 Kick',
    'Heavy Berlin four-on-the-floor punch with deep chest weight.',
    {
      sampleBank: 't909_bd',
      sampleIndex: 1,
      punch: 0.78,
      rumble: 0.56,
      drive: 0.36,
      subBlend: 0.65,
      subDecay: 0.44,
      pitchPunch: 0.58,
      rumbleTone: 0.34,
      sidechainTrigger: true,
      steps: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
    },
  ),
  kickPreset(
    'kick-industrial-hammer',
    'industrial',
    'Industrial Hammer Kick',
    'Hard-clipped underground stomp built for raw warehouse tension.',
    {
      sampleBank: 'tind_bd',
      sampleIndex: 1,
      punch: 0.86,
      rumble: 0.64,
      drive: 0.72,
      subBlend: 0.52,
      subDecay: 0.38,
      pitchPunch: 0.72,
      rumbleTone: 0.42,
      sidechainTrigger: true,
      steps: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0.5, 0],
    },
  ),
  kickPreset(
    'kick-minimal-tight',
    'minimal',
    'Minimal Tight Kick',
    'Clean, focused low-end thump that leaves wide space for groove.',
    {
      sampleBank: 't909_bd',
      sampleIndex: 2,
      punch: 0.85,
      rumble: 0.28,
      drive: 0.22,
      subBlend: 0.7,
      subDecay: 0.3,
      pitchPunch: 0.48,
      rumbleTone: 0.28,
      sidechainTrigger: true,
      steps: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
    },
  ),

  // Hi-Hats (3)
  hatPreset(
    'hat-berlin-offbeat',
    'warehouse',
    'Berlin Offbeat Hat',
    'Crisp 909 offbeat lift with subtle dark closed hat momentum.',
    {
      closedIndex: 0,
      openIndex: 0,
      openness: 0.46,
      movement: 0.52,
      brightness: 0.64,
      closedOpenBlend: 0.42,
      euclideanEnabled: false,
      euclideanHits: 6,
      euclideanSteps: 16,
      euclideanRotate: 0,
      stereoDrift: 0.28,
      hpTrim: 0.32,
      steps: [0, 1, 2, 0, 0, 1, 2, 0, 0, 1, 2, 0, 0, 1, 2, 1],
    },
  ),
  hatPreset(
    'hat-euclidean-minimal',
    'minimal',
    'Hypnotic Euclidean Hat',
    'Shifting odd-numbered hat accents locked around the pulse.',
    {
      closedIndex: 2,
      openIndex: 1,
      openness: 0.34,
      movement: 0.68,
      brightness: 0.56,
      closedOpenBlend: 0.28,
      euclideanEnabled: true,
      euclideanHits: 7,
      euclideanSteps: 16,
      euclideanRotate: 2,
      stereoDrift: 0.44,
      hpTrim: 0.4,
      steps: [1, 0, 2, 0, 1, 0, 1, 0, 0, 2, 1, 0, 1, 0, 2, 0],
    },
  ),
  hatPreset(
    'hat-acid-16th',
    'acid',
    'Acid Peak 16th Hat',
    'Relentless high-energy 16th-note shimmer with peak-hour sizzle.',
    {
      closedIndex: 3,
      openIndex: 2,
      openness: 0.62,
      movement: 0.74,
      brightness: 0.78,
      closedOpenBlend: 0.52,
      euclideanEnabled: false,
      euclideanHits: 9,
      euclideanSteps: 16,
      euclideanRotate: 1,
      stereoDrift: 0.36,
      hpTrim: 0.25,
      steps: [1, 1, 2, 1, 1, 1, 2, 1, 1, 1, 2, 1, 1, 1, 2, 2],
    },
  ),

  // Snares & Claps (4)
  snarePreset(
    'clap-industrial-909',
    'industrial',
    'Industrial 909 Clap',
    'Wide, snappy warehouse clap cutting straight through the mix.',
    {
      soundKind: 'clap909',
      sampleIndex: 1,
      snap: 0.76,
      space: 0.38,
      fill: 0.22,
      bpTone: 0.54,
      pitch: 0.5,
      autoBuildRoll: false,
      steps: [0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0],
    },
  ),
  snarePreset(
    'snare-build-roll',
    'warehouse',
    'Build-Up Snare Roll',
    'Tight industrial snare primed to accelerate into the drop.',
    {
      soundKind: 'indSnare',
      sampleIndex: 0,
      snap: 0.8,
      space: 0.32,
      fill: 0.68,
      bpTone: 0.6,
      pitch: 0.55,
      autoBuildRoll: true,
      steps: [0, 0, 0, 0, 2, 0, 0, 1, 0, 0, 1, 0, 2, 0, 1, 1],
    },
  ),
  snarePreset(
    'rim-minimal-click',
    'minimal',
    'Minimal Rim Click',
    'Dry, syncopated rim hits adding hypnotic pocket between kicks.',
    {
      soundKind: 'rim',
      sampleIndex: 0,
      snap: 0.64,
      space: 0.26,
      fill: 0.3,
      bpTone: 0.66,
      pitch: 0.62,
      autoBuildRoll: false,
      steps: [0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0],
    },
  ),
  snarePreset(
    'metal-ebm-clang',
    'industrial',
    'EBM Metal Clang',
    'Cold metallic percussion strikes built for 90s industrial drive.',
    {
      soundKind: 'metal',
      sampleIndex: 1,
      snap: 0.84,
      space: 0.45,
      fill: 0.35,
      bpTone: 0.72,
      pitch: 0.44,
      autoBuildRoll: false,
      steps: [0, 0, 0, 1, 2, 0, 0, 0, 0, 1, 0, 0, 2, 0, 0, 1],
    },
  ),

  // Acid 303 (3)
  acidPreset(
    'acid-303-peak',
    'acid',
    'Peak 303 Acid',
    'Screaming sawtooth bassline with classic accented acid slides.',
    {
      wave: 'sawtooth',
      tone: 0.56,
      bite: 0.74,
      drive: 0.58,
      envDepth: 0.78,
      decay: 0.46,
      slideDensity: 0.48,
      octave: 2,
      duckDepth: 0.54,
      steps: makeAcidSteps([
        { step: 0, degree: 0, accent: true },
        { step: 2, degree: 2 },
        { step: 3, degree: 4, slide: true },
        { step: 4, degree: 0, accent: true },
        { step: 6, degree: 3 },
        { step: 8, degree: 0 },
        { step: 10, degree: 6, accent: true, slide: true },
        { step: 11, degree: 4 },
        { step: 12, degree: 0, accent: true },
        { step: 14, degree: 7, slide: true },
      ]),
    },
  ),
  acidPreset(
    'acid-square-hypnotic',
    'minimal',
    'Hypnotic Square 303',
    'Hollow square-wave acid sequence locked into a late-night trance.',
    {
      wave: 'square',
      tone: 0.42,
      bite: 0.62,
      drive: 0.38,
      envDepth: 0.66,
      decay: 0.4,
      slideDensity: 0.36,
      octave: 2,
      duckDepth: 0.48,
      steps: makeAcidSteps([
        { step: 0, degree: 0, accent: true },
        { step: 3, degree: 2, slide: true },
        { step: 6, degree: 0 },
        { step: 8, degree: 4, accent: true },
        { step: 11, degree: 3, slide: true },
        { step: 14, degree: 2 },
      ]),
    },
  ),
  acidPreset(
    'acid-warehouse-scream',
    'warehouse',
    'Warehouse Acid Line',
    'Driving Berlin acid riff tailored for long tension sweeps.',
    {
      wave: 'sawtooth',
      tone: 0.62,
      bite: 0.8,
      drive: 0.64,
      envDepth: 0.82,
      decay: 0.5,
      slideDensity: 0.52,
      octave: 2,
      duckDepth: 0.6,
      steps: makeAcidSteps([
        { step: 0, degree: 0, accent: true },
        { step: 2, degree: 0 },
        { step: 4, degree: 3, accent: true, slide: true },
        { step: 6, degree: 4 },
        { step: 8, degree: 2 },
        { step: 10, degree: 6, accent: true },
        { step: 12, degree: 0, accent: true, slide: true },
        { step: 14, degree: 4 },
        { step: 15, degree: 7 },
      ]),
    },
  ),

  // Sub Bass (3)
  subPreset(
    'bass-rolling-sub',
    'warehouse',
    'Rolling 16th Sub',
    'Relentless rolling sub-bass groove ducking cleanly under the kick.',
    {
      groove: 'rolling16',
      weight: 0.82,
      tone: 0.36,
      duck: 0.74,
      subSawBlend: 0.28,
      decay: 0.42,
      barTranspose: false,
      steps: makeSubSteps([
        { step: 1, degree: 0 },
        { step: 2, degree: 0 },
        { step: 3, degree: 0 },
        { step: 5, degree: 0 },
        { step: 6, degree: 2 },
        { step: 7, degree: 0 },
        { step: 9, degree: 0 },
        { step: 10, degree: 0 },
        { step: 11, degree: 4 },
        { step: 13, degree: 0 },
        { step: 14, degree: 2 },
        { step: 15, degree: 0 },
      ]),
    },
  ),
  subPreset(
    'bass-offbeat-pump',
    'minimal',
    'Offbeat Pump Sub',
    'Classic bouncing offbeat sub weight with hypnotic clarity.',
    {
      groove: 'offbeat',
      weight: 0.86,
      tone: 0.3,
      duck: 0.78,
      subSawBlend: 0.18,
      decay: 0.48,
      barTranspose: false,
      steps: makeSubSteps([
        { step: 2, degree: 0 },
        { step: 6, degree: 0 },
        { step: 10, degree: 2 },
        { step: 14, degree: 0 },
      ]),
    },
  ),
  subPreset(
    'bass-ebm-drive',
    'industrial',
    'EBM Driven Bass',
    'Gritty saw-blended bass pulse built for raw 90s warehouse power.',
    {
      groove: 'hypnotic',
      weight: 0.78,
      tone: 0.62,
      duck: 0.68,
      subSawBlend: 0.68,
      decay: 0.38,
      barTranspose: true,
      steps: makeSubSteps([
        { step: 0, degree: 0 },
        { step: 2, degree: 0 },
        { step: 4, degree: 4 },
        { step: 6, degree: 0 },
        { step: 8, degree: 2 },
        { step: 10, degree: 0 },
        { step: 12, degree: 6 },
        { step: 14, degree: 4 },
      ]),
    },
  ),

  // Dark Pads (3)
  padPreset(
    'pad-fm9-drone',
    'warehouse',
    'Dark Minor Drone',
    'Brooding warehouse atmosphere hovering over deep minor ninths.',
    {
      mode: 'drone',
      darkness: 0.72,
      space: 0.76,
      motion: 0.44,
      progressionId: 'fm9_drone',
      attack: 0.38,
      release: 0.72,
      stabHits: 1,
      detune: 0.36,
      hpTrim: 0.3,
      duckDepth: 0.42,
    },
  ),
  padPreset(
    'pad-dub-chord',
    'minimal',
    'Dub Minor Chord',
    'Warm filtered chord hits ready to cascade through tape echo.',
    {
      mode: 'dubChord',
      darkness: 0.5,
      space: 0.68,
      motion: 0.56,
      progressionId: 'dub_minor',
      attack: 0.12,
      release: 0.54,
      stabHits: 3,
      detune: 0.28,
      hpTrim: 0.36,
      duckDepth: 0.3,
    },
  ),
  padPreset(
    'pad-warehouse-stab',
    'warehouse',
    'Warehouse Chord Stab',
    'Sharp Berlin chord stabs cutting through cavernous space.',
    {
      mode: 'warehouseStab',
      darkness: 0.52,
      space: 0.62,
      motion: 0.64,
      progressionId: 'berlin_tension',
      attack: 0.08,
      release: 0.46,
      stabHits: 3,
      detune: 0.42,
      hpTrim: 0.4,
      duckDepth: 0.5,
    },
  ),

  // Mid stabs (2): chords that sit in the middle of the mix, between the bass and the hats.
  padPreset(
    'stab-dub-techno',
    'minimal',
    'Dub Techno Stab',
    'Short minor chord hits that ring out through the echo, the classic deep dub techno sound.',
    {
      mode: 'dubChord',
      darkness: 0.34,
      space: 0.3,
      motion: 0.5,
      progressionId: 'dub_m9',
      attack: 0.04,
      release: 0.46,
      stabHits: 2,
      detune: 0.3,
      hpTrim: 0.34,
      duckDepth: 0.18,
    },
  ),
  padPreset(
    'stab-ebm-presence',
    'industrial',
    'EBM Presence Stab',
    'Bright, tight chord jabs that cut through a heavy body-music groove.',
    {
      mode: 'warehouseStab',
      darkness: 0.22,
      space: 0.22,
      motion: 0.46,
      progressionId: 'berlin_tension',
      attack: 0.02,
      release: 0.48,
      stabHits: 8,
      detune: 0.44,
      hpTrim: 0.46,
      duckDepth: 0.15,
    },
  ),

  // FX Nodes (9)
  fxPreset< 'filter' >(
    'fx-filter',
    'filter',
    'minimal',
    'Dark Sweep Filter',
    'Smooth tonal shaping with gentle rhythmic movement.',
    {
      mode: 'lowpass',
      tone: 0.54,
      resonance: 0.36,
      autoMove: 0.28,
    },
  ),
  fxPreset<'filter'>(
    'fx-filter-acid-bp',
    'filter',
    'acid',
    'Acid Band Sculptor',
    'Focused mid-band bite that makes synths and hats cut.',
    {
      mode: 'bandpass',
      tone: 0.62,
      resonance: 0.58,
      autoMove: 0.42,
    },
  ),
  fxPreset<'filterRiser'>(
    'fx-filter-riser',
    'filterRiser',
    'warehouse',
    'Tension Filter Riser',
    'Sweeping upward lift with white-hot noise build into drops.',
    {
      shape: 'openUp',
      startHz: 180,
      endHz: 11000,
      noiseLift: 0.35,
    },
  ),
  fxPreset<'rumble'>(
    'fx-rumble',
    'rumble',
    'warehouse',
    'Warehouse Rumble',
    'Deep rolling sub-tail behind your kick for massive room weight.',
    {
      subLevel: 0.74,
      roomSize: 0.64,
      tone: 0.34,
      dryPass: true,
    },
  ),
  fxPreset<'tapeDelay'>(
    'fx-tape-delay',
    'tapeDelay',
    'minimal',
    'Dub Tape Echo',
    'Syncopated dotted-16th analog echoes that widen every stab.',
    {
      sync: '3/16',
      echoes: 0.58,
      mix: 0.42,
      darkness: 0.52,
    },
  ),
  fxPreset<'tapeDelay'>(
    'fx-acid-echo',
    'tapeDelay',
    'acid',
    'Acid 1/8th Slap',
    'Tight eighth-note repeats adding drive and bounce to acid riffs.',
    {
      sync: '1/8',
      echoes: 0.62,
      mix: 0.36,
      darkness: 0.34,
    },
  ),
  fxPreset<'hallSpace'>(
    'fx-hall-space',
    'hallSpace',
    'warehouse',
    'Berlin Hall Space',
    'Cavernous concrete reverb keeping the low-end clean and tight.',
    {
      size: 0.8,
      mix: 0.46,
      lowCutHz: 180,
    },
  ),
  fxPreset<'driveChop'>(
    'fx-drive-chop',
    'driveChop',
    'industrial',
    'Drive & Chop 16th',
    'Raw saturation sliced by sharp 16th-note rhythmic gating.',
    {
      grit: 0.62,
      chop: '16th',
      mix: 0.54,
    },
  ),
  fxPreset<'driveChop'>(
    'fx-stutter-gate',
    'driveChop',
    'acid',
    'Peak Stutter Drive',
    'Aggressive stutter chop for instant breakdown and drop energy.',
    {
      grit: 0.48,
      chop: 'stutter',
      mix: 0.64,
    },
  ),
];

export function getPresetById(id: string): NodePresetDef | undefined {
  return SOUND_PRESETS.find((preset) => preset.id === id);
}

export function getPresetsBySoundType(soundType: SoundNodeType): readonly SoundPresetDef[] {
  return SOUND_PRESETS.filter(
    (preset): preset is SoundPresetDef => preset.kind === 'sound' && preset.soundType === soundType,
  );
}
