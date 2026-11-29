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

/** The canvas column every part card sits in, and the gap between part cards. */
const STAGE_X = 1100;
const STAGE_TOP_Y = 60;
const STAGE_ROW_GAP = 130;
const MASTER_GAP = 160;
const DEFAULT_MASTER_GAIN = 0.9;

type PartDef = Pick<StageNode, 'id' | 'stageKind' | 'label' | 'bars'>;

/**
 * A full DJ-friendly techno arrangement, 96 bars: a 16-bar intro to mix in on, a short build,
 * the first drop, a long breakdown, a second build, a bigger second drop and an outro that
 * mirrors the intro. Every part is a multiple of 8 bars, so changes land on the phrase.
 */
export const SONG_PARTS: readonly PartDef[] = [
  { id: 'intro', stageKind: 'intro', label: 'INTRO', bars: 16 },
  { id: 'build', stageKind: 'build', label: 'BUILD', bars: 8 },
  { id: 'main', stageKind: 'main', label: 'MAIN', bars: 16 },
  { id: 'break', stageKind: 'break', label: 'BREAK', bars: 16 },
  { id: 'build-2', stageKind: 'build', label: 'BUILD 2', bars: 8 },
  { id: 'main-2', stageKind: 'main', label: 'MAIN 2', bars: 16 },
  { id: 'outro', stageKind: 'outro', label: 'OUTRO', bars: 16 },
];

/** The short five-part spine an empty canvas starts from. */
export const CLASSIC_PARTS: readonly PartDef[] = [
  { id: 'intro', stageKind: 'intro', label: 'INTRO', bars: 8 },
  { id: 'build', stageKind: 'build', label: 'BUILD', bars: 8 },
  { id: 'main', stageKind: 'main', label: 'MAIN', bars: 16 },
  { id: 'break', stageKind: 'break', label: 'BREAK', bars: 8 },
  { id: 'outro', stageKind: 'outro', label: 'OUTRO', bars: 8 },
];

function createStages(parts: readonly PartDef[]): StageNode[] {
  return parts.map((part, index) => ({
    ...part,
    kind: 'stage',
    position: { x: STAGE_X, y: STAGE_TOP_Y + index * STAGE_ROW_GAP },
  }));
}

function createMasterNode(gain: number, stages: readonly StageNode[]): MasterNode {
  const lowestStageY = Math.max(STAGE_TOP_Y, ...stages.map((stage) => stage.position.y));
  return { id: 'master', kind: 'master', label: 'Master', gain, position: { x: STAGE_X, y: lowestStageY + MASTER_GAP } };
}

export function makeSoundFromPreset(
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

/**
 * A starter mix sets its balance on the track faders (dB), not in the presets, so a preset dropped
 * into a new patch still starts at 0 dB. The kick comes down and the mids come up: a lone stab
 * 20 dB under the kick never reads in the mix.
 */
export function withLevel(node: SoundNode, levelDb: number): SoundNode {
  return { ...node, level: levelDb };
}

export function makeFxFromPreset(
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

/** A sound card plus its fader level, laid out top to bottom with sequential orbit ids. */
export interface RigSoundSpec {
  id: string;
  presetId: string;
  levelDb?: number;
  label?: string;
}

const SOUND_X = 110;
const SOUND_TOP_Y = 80;
const SOUND_ROW_GAP = 160;

export function soundStack(specs: readonly RigSoundSpec[]): SoundNode[] {
  return specs.map((spec, index) => {
    const node = makeSoundFromPreset(spec.id, spec.presetId, index + 1, SOUND_TOP_Y + index * SOUND_ROW_GAP, SOUND_X, spec.label);
    return spec.levelDb === undefined ? node : withLevel(node, spec.levelDb);
  });
}

/** One FX card, placed beside the sound row it serves (`row` counts from 0, `column` 0 or 1). */
export interface RigFxSpec {
  id: string;
  presetId: string;
  row: number;
  column?: 0 | 1;
  label?: string;
  params?: FxNode['params'];
}

const FX_COLUMNS = [480, 770] as const;
const FX_COLUMN_STAGGER = 50;

export function fxColumn(specs: readonly RigFxSpec[]): FxNode[] {
  return specs.map((spec) => {
    const column = spec.column ?? 0;
    const y = SOUND_TOP_Y + spec.row * SOUND_ROW_GAP + column * FX_COLUMN_STAGGER;
    const node = makeFxFromPreset(spec.id, spec.presetId, y, FX_COLUMNS[column], spec.label);
    return spec.params ? ({ ...node, params: { ...spec.params } } as FxNode) : node;
  });
}

/** A cell of the song grid: the dry sound, one FX card it runs through, or silent. */
export const DRY = 'dry';
export const OFF = null;
export type PartCell = typeof DRY | string | typeof OFF;
export type ArrangementGrid = Readonly<Record<string, readonly PartCell[]>>;

/**
 * Turns a song grid (one row per sound, one cell per part, like the TRACKS screen) into edges.
 * A sound feeds each FX it uses once; each FX or dry sound feeds every part it plays in.
 */
export function arrangementEdges(grid: ArrangementGrid, parts: readonly PartDef[]): StudioEdge[] {
  const pairs: [string, string][] = [];
  const seen = new Set<string>();
  const add = (source: string, target: string) => {
    const key = `${source}>${target}`;
    if (seen.has(key)) return;
    seen.add(key);
    pairs.push([source, target]);
  };
  for (const [soundId, cells] of Object.entries(grid)) {
    if (cells.length !== parts.length) {
      throw new Error(`Song grid row ${soundId} has ${cells.length} cells for ${parts.length} parts`);
    }
    cells.forEach((cell) => {
      if (cell !== OFF && cell !== DRY) add(soundId, cell);
    });
    cells.forEach((cell, index) => {
      if (cell !== OFF) add(cell === DRY ? soundId : cell, parts[index].id);
    });
  }
  return pairs.map(([source, target], index) => ({ id: `edge-${index + 1}`, source, target }));
}

export interface RigDocumentSpec {
  name: string;
  bpm: number;
  rootNote: string;
  scale: ScaleName;
  swing: number;
  activeStageId: string;
  sounds: readonly SoundNode[];
  fxs: readonly FxNode[];
  edges: readonly StudioEdge[];
  parts?: readonly PartDef[];
  masterGain?: number;
}

export function assembleDocument(spec: RigDocumentSpec): PatchDocument {
  const parts = spec.parts ?? SONG_PARTS;
  const stages = createStages(parts);
  const nodes: StudioNode[] = [
    ...spec.sounds,
    ...spec.fxs,
    ...stages,
    createMasterNode(spec.masterGain ?? DEFAULT_MASTER_GAIN, stages),
  ];
  return {
    schemaVersion: 1,
    meta: {
      name: spec.name,
      bpm: spec.bpm,
      rootNote: spec.rootNote,
      scale: spec.scale,
      swing: spec.swing,
      autoSidechain: true,
    },
    transport: {
      playMode: 'loop',
      activeStageId: spec.activeStageId,
      stageQuantize: 'bar',
      editQuantize: 'beat',
    },
    stageOrder: parts.map((part) => part.id),
    nodes,
    edges: [...spec.edges],
  };
}

export interface StarterRigDef {
  id: string;
  name: string;
  vibe: TechnoVibe | 'starter';
  bpm: number;
  keyLabel: string;
  description: string;
  build: () => PatchDocument;
}

export interface SongRigSpec extends Omit<StarterRigDef, 'build'> {
  rootNote: string;
  scale: ScaleName;
  swing: number;
  masterGain?: number;
  sounds: readonly RigSoundSpec[];
  fxs: readonly RigFxSpec[];
  /** One row per sound id, one cell per SONG_PARTS entry. */
  grid: ArrangementGrid;
}

/** A starter set on the full song arrangement, built fresh on every call. */
export function songRig(spec: SongRigSpec): StarterRigDef {
  const { rootNote, scale, swing, masterGain, sounds, fxs, grid, ...card } = spec;
  return {
    ...card,
    build: () =>
      assembleDocument({
        name: spec.name,
        bpm: spec.bpm,
        rootNote,
        scale,
        swing,
        activeStageId: 'main',
        sounds: soundStack(sounds),
        fxs: fxColumn(fxs),
        edges: arrangementEdges(grid, SONG_PARTS),
        masterGain,
      }),
  };
}
