import type {
  FxNode,
  MasterNode,
  PatchDocument,
  ScaleName,
  SoundNode,
  StageNode,
  StudioEdge,
  StudioNode,
} from '../model/schema';
import { getPresetById, type TechnoVibe } from './sound-presets';

export interface StarterRigDef {
  id: string;
  name: string;
  vibe: TechnoVibe | 'starter';
  bpm: number;
  keyLabel: string;
  description: string;
  build: () => PatchDocument;
}

const STAGE_ORDER = ['intro', 'build', 'main', 'break', 'outro'] as const;

function createStandardStages(): StageNode[] {
  return [
    { id: 'intro', kind: 'stage', stageKind: 'intro', label: 'INTRO', bars: 8, position: { x: 820, y: 60 } },
    { id: 'build', kind: 'stage', stageKind: 'build', label: 'BUILD', bars: 8, position: { x: 820, y: 190 } },
    { id: 'main', kind: 'stage', stageKind: 'main', label: 'MAIN', bars: 16, position: { x: 820, y: 320 } },
    { id: 'break', kind: 'stage', stageKind: 'break', label: 'BREAK', bars: 8, position: { x: 820, y: 450 } },
    { id: 'outro', kind: 'stage', stageKind: 'outro', label: 'OUTRO', bars: 8, position: { x: 820, y: 580 } },
  ];
}

const DEFAULT_MASTER_GAIN = 0.9;

function createMasterNode(gain = DEFAULT_MASTER_GAIN): MasterNode {
  return {
    id: 'master',
    kind: 'master',
    label: 'Master',
    gain,
    position: { x: 820, y: 740 },
  };
}

function makeSoundFromPreset(
  id: string,
  presetId: string,
  orbitId: number,
  y: number,
  x = 120,
  labelOverride?: string,
): SoundNode {
  const preset = getPresetById(presetId);
  if (!preset || preset.kind !== 'sound') {
    throw new Error(`Missing sound preset: ${presetId}`);
  }
  return {
    id,
    kind: 'sound',
    soundType: preset.soundType,
    role: preset.role,
    label: labelOverride ?? preset.name,
    presetId: preset.id,
    orbitId,
    position: { x, y },
    expanded: false,
    muted: false,
    solo: false,
    params: structuredClone(preset.params),
  } as SoundNode;
}

function makeFxFromPreset(
  id: string,
  presetId: string,
  y: number,
  x = 490,
  labelOverride?: string,
): FxNode {
  const preset = getPresetById(presetId);
  if (!preset || preset.kind !== 'fx') {
    throw new Error(`Missing FX preset: ${presetId}`);
  }
  return {
    id,
    kind: 'fx',
    fxType: preset.fxType,
    label: labelOverride ?? preset.name,
    presetId: preset.id,
    position: { x, y },
    bypassed: false,
    params: structuredClone(preset.params),
  } as FxNode;
}

function makeEdges(pairs: readonly [string, string][]): StudioEdge[] {
  return pairs.map(([source, target], index) => ({
    id: `edge-${index + 1}`,
    source,
    target,
  }));
}

function assembleDocument(
  name: string,
  bpm: number,
  rootNote: string,
  scale: ScaleName,
  swing: number,
  activeStageId: string,
  soundNodes: SoundNode[],
  fxNodes: FxNode[],
  edges: StudioEdge[],
  masterGain = DEFAULT_MASTER_GAIN,
): PatchDocument {
  const nodes: StudioNode[] = [
    ...soundNodes,
    ...fxNodes,
    ...createStandardStages(),
    createMasterNode(masterGain),
  ];

  return {
    schemaVersion: 1,
    meta: {
      name,
      bpm,
      rootNote,
      scale,
      swing,
      autoSidechain: true,
    },
    transport: {
      playMode: 'loop',
      activeStageId,
      stageQuantize: 'bar',
      editQuantize: 'beat',
    },
    stageOrder: [...STAGE_ORDER],
    nodes,
    edges,
  };
}

export const STARTER_RIGS: readonly StarterRigDef[] = [
  {
    id: 'berlin-warehouse',
    name: 'Berlin Warehouse',
    vibe: 'warehouse',
    bpm: 134,
    keyLabel: 'F Minor',
    description: 'Pounding 909 kick into deep rumble, Berlin offbeat hats, sweeping 303 acid, and echoing dark drone.',
    build: () => {
      const sounds: SoundNode[] = [
        makeSoundFromPreset('kick-main', 'kick-warehouse-909', 1, 80, 110),
        makeSoundFromPreset('hat-main', 'hat-berlin-offbeat', 2, 240, 110),
        makeSoundFromPreset('acid-main', 'acid-warehouse-scream', 3, 400, 110),
        makeSoundFromPreset('pad-main', 'pad-fm9-drone', 4, 560, 110),
        makeSoundFromPreset('bass-main', 'bass-rolling-sub', 5, 720, 110),
        makeSoundFromPreset('roll-main', 'snare-build-roll', 6, 880, 110),
      ];
      const fxs: FxNode[] = [
        makeFxFromPreset('fx-rumble', 'fx-rumble', 80, 480),
        makeFxFromPreset('fx-riser', 'fx-filter-riser', 240, 480),
        makeFxFromPreset('fx-delay', 'fx-tape-delay', 400, 480),
        makeFxFromPreset('fx-hall', 'fx-hall-space', 560, 480),
      ];
      const edges = makeEdges([
        ['kick-main', 'fx-rumble'],
        ['fx-rumble', 'main'],
        ['kick-main', 'intro'],
        ['kick-main', 'build'],
        ['kick-main', 'outro'],
        ['hat-main', 'build'],
        ['hat-main', 'main'],
        ['hat-main', 'outro'],
        ['acid-main', 'fx-riser'],
        ['fx-riser', 'build'],
        ['acid-main', 'fx-delay'],
        ['fx-delay', 'main'],
        ['pad-main', 'fx-hall'],
        ['fx-hall', 'intro'],
        ['fx-hall', 'main'],
        ['fx-hall', 'break'],
        ['bass-main', 'main'],
        ['roll-main', 'build'],
      ]);
      return assembleDocument('Berlin Warehouse', 134, 'F', 'minor', 0.08, 'main', sounds, fxs, edges);
    },
  },
  {
    id: 'acid-peak',
    name: 'Acid Peak Hour',
    vibe: 'acid',
    bpm: 138,
    keyLabel: 'A Minor',
    description: 'High-velocity 138 BPM 303 screamer backed by driving 909 drums, build riser, and cavernous break pad.',
    build: () => {
      const sounds: SoundNode[] = [
        makeSoundFromPreset('kick-acid', 'kick-warehouse-909', 1, 60, 110),
        makeSoundFromPreset('hat-acid', 'hat-acid-16th', 2, 200, 110),
        makeSoundFromPreset('clap-acid', 'clap-industrial-909', 3, 340, 110),
        makeSoundFromPreset('acid-peak', 'acid-303-peak', 4, 480, 110),
        makeSoundFromPreset('pad-acid', 'pad-fm9-drone', 5, 620, 110),
        makeSoundFromPreset('roll-acid', 'snare-build-roll', 6, 760, 110),
      ];
      const fxs: FxNode[] = [
        makeFxFromPreset('fx-riser', 'fx-filter-riser', 180, 480),
        makeFxFromPreset('fx-acid-echo', 'fx-acid-echo', 380, 480),
        makeFxFromPreset('fx-hall', 'fx-hall-space', 580, 480),
      ];
      const edges = makeEdges([
        ['kick-acid', 'intro'],
        ['kick-acid', 'build'],
        ['kick-acid', 'main'],
        ['kick-acid', 'outro'],
        ['hat-acid', 'intro'],
        ['hat-acid', 'build'],
        ['hat-acid', 'main'],
        ['hat-acid', 'outro'],
        ['clap-acid', 'build'],
        ['clap-acid', 'main'],
        ['acid-peak', 'fx-riser'],
        ['fx-riser', 'build'],
        ['acid-peak', 'fx-acid-echo'],
        ['fx-acid-echo', 'main'],
        ['pad-acid', 'fx-hall'],
        ['fx-hall', 'break'],
        ['roll-acid', 'build'],
      ]);
      return assembleDocument('Acid Peak Hour', 138, 'A', 'minor', 0.05, 'main', sounds, fxs, edges);
    },
  },
  {
    id: 'hypnotic-minimal',
    name: 'Hypnotic Minimal',
    vibe: 'minimal',
    bpm: 128,
    keyLabel: 'D Minor',
    description: 'Focused minimal kick, Euclidean hi-hat rotation, rolling sub bass, and dub chords soaked in tape echo.',
    build: () => {
      const sounds: SoundNode[] = [
        makeSoundFromPreset('kick-min', 'kick-minimal-tight', 1, 80, 110),
        makeSoundFromPreset('hat-min', 'hat-euclidean-minimal', 2, 240, 110),
        makeSoundFromPreset('sub-min', 'bass-rolling-sub', 3, 400, 110),
        makeSoundFromPreset('pad-min', 'pad-dub-chord', 4, 560, 110),
        makeSoundFromPreset('roll-min', 'snare-build-roll', 5, 720, 110),
      ];
      const hatFilter = makeFxFromPreset('fx-filter', 'fx-filter', 240, 480);
      const fxs: FxNode[] = [
        // The hats sweep through a high-pass: the preset low-pass near 1.4 kHz muffled them away.
        { ...hatFilter, params: { mode: 'highpass', tone: 0.62, resonance: 0.3, autoMove: 0.28 } } as FxNode,
        makeFxFromPreset('fx-delay', 'fx-tape-delay', 480, 480),
      ];
      const edges = makeEdges([
        ['kick-min', 'intro'],
        ['kick-min', 'build'],
        ['kick-min', 'main'],
        ['kick-min', 'outro'],
        ['hat-min', 'fx-filter'],
        ['fx-filter', 'intro'],
        ['fx-filter', 'build'],
        ['fx-filter', 'main'],
        ['fx-filter', 'outro'],
        ['sub-min', 'build'],
        ['sub-min', 'main'],
        ['pad-min', 'fx-delay'],
        ['fx-delay', 'intro'],
        ['fx-delay', 'main'],
        ['fx-delay', 'break'],
        ['roll-min', 'build'],
        // The dub chord echoes tease in BUILD, so the build is more than a thinned kick.
        ['fx-delay', 'build'],
      ]);
      // A sparse rig with a tight kick: it sat about 3 LU under the others, so it drives the master harder.
      return assembleDocument('Hypnotic Minimal', 128, 'D', 'minor', 0.1, 'main', sounds, fxs, edges, 1.5);
    },
  },
  {
    id: 'industrial-90s',
    name: 'Industrial 90s EBM',
    vibe: 'industrial',
    bpm: 124,
    keyLabel: 'C Minor',
    description: 'Hammering industrial kick, metallic snare clangs, gritty EBM bass, and sliced Drive & Chop tension.',
    build: () => {
      const sounds: SoundNode[] = [
        makeSoundFromPreset('kick-ind', 'kick-industrial-hammer', 1, 80, 110),
        makeSoundFromPreset('metal-ind', 'metal-ebm-clang', 2, 240, 110),
        makeSoundFromPreset('rim-ind', 'rim-minimal-click', 3, 400, 110),
        makeSoundFromPreset('bass-ind', 'bass-ebm-drive', 4, 560, 110),
        makeSoundFromPreset('roll-ind', 'snare-build-roll', 5, 720, 110),
      ];
      const fxs: FxNode[] = [
        makeFxFromPreset('fx-drive', 'fx-drive-chop', 260, 480),
        makeFxFromPreset('fx-hall', 'fx-hall-space', 460, 480),
      ];
      const edges = makeEdges([
        ['kick-ind', 'intro'],
        ['kick-ind', 'build'],
        ['kick-ind', 'main'],
        ['kick-ind', 'outro'],
        ['metal-ind', 'fx-drive'],
        ['fx-drive', 'build'],
        ['fx-drive', 'main'],
        ['rim-ind', 'intro'],
        ['rim-ind', 'main'],
        ['rim-ind', 'break'],
        ['bass-ind', 'main'],
        ['bass-ind', 'outro'],
        ['metal-ind', 'fx-hall'],
        ['fx-hall', 'break'],
        ['roll-ind', 'build'],
      ]);
      return assembleDocument('Industrial 90s EBM', 124, 'C', 'minor', 0.04, 'main', sounds, fxs, edges);
    },
  },
  {
    id: 'starter-drum-kit',
    name: 'Starter Drum Kit',
    vibe: 'starter',
    bpm: 132,
    keyLabel: 'F Minor',
    description: 'Locked 909 drum foundation wired across your set so you can immediately layer acid, sub, and space.',
    build: () => {
      const sounds: SoundNode[] = [
        makeSoundFromPreset('kick-kit', 'kick-warehouse-909', 1, 120, 110),
        makeSoundFromPreset('hat-kit', 'hat-berlin-offbeat', 2, 300, 110),
        makeSoundFromPreset('clap-kit', 'clap-industrial-909', 3, 480, 110),
        makeSoundFromPreset('roll-kit', 'snare-build-roll', 4, 660, 110),
      ];
      const edges = makeEdges([
        ['kick-kit', 'intro'],
        ['kick-kit', 'build'],
        ['kick-kit', 'main'],
        ['kick-kit', 'outro'],
        ['hat-kit', 'intro'],
        ['hat-kit', 'build'],
        ['hat-kit', 'main'],
        ['hat-kit', 'outro'],
        ['clap-kit', 'intro'],
        ['clap-kit', 'build'],
        ['clap-kit', 'main'],
        ['clap-kit', 'outro'],
        ['roll-kit', 'build'],
      ]);
      return assembleDocument('Starter Drum Kit', 132, 'F', 'minor', 0.07, 'main', sounds, [], edges);
    },
  },
  {
    id: 'empty-guided',
    name: 'Empty Guided Canvas',
    vibe: 'starter',
    bpm: 132,
    keyLabel: 'F Minor',
    description: 'Blank 5-stage Techno spine ready to build your live rig from scratch with Smart Guide coaching.',
    build: () =>
      assembleDocument('Empty Guided Canvas', 132, 'F', 'minor', 0.06, 'intro', [], [], []),
  },
];
