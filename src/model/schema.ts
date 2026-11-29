import { parameterError } from './param-validation';
import { isValidSoundLevel } from './sound-level';

export type ScaleName = 'minor' | 'phrygian' | 'dorian' | 'harmonicMinor';
export type MusicalRole = 'pulse' | 'top' | 'perc' | 'bass' | 'space';
export type SoundNodeType = 'kick' | 'hihat' | 'snare' | 'acid303' | 'subBass' | 'darkPad';
export type FxNodeType = 'filter' | 'filterRiser' | 'rumble' | 'tapeDelay' | 'hallSpace' | 'driveChop';
export type StageKind = 'intro' | 'build' | 'main' | 'break' | 'outro' | 'custom';
export type StageBars = 4 | 8 | 16 | 32;
export type QuantizeMode = 'bar' | 'beat' | 'instant';
export type EditQuantizeMode = 'beat' | 'instant';

export interface NodePosition {
  x: number;
  y: number;
}

export interface PatchMeta {
  name: string;
  bpm: number;
  rootNote: string;
  scale: ScaleName;
  swing: number;
  autoSidechain: boolean;
}

export interface TransportConfig {
  playMode: 'loop' | 'flow';
  activeStageId: string;
  stageQuantize: QuantizeMode;
  editQuantize: EditQuantizeMode;
}

export interface KickParams {
  sampleBank: 't909_bd' | 'tind_bd';
  sampleIndex: number;
  punch: number;
  rumble: number;
  drive: number;
  subBlend: number;
  subDecay: number;
  pitchPunch: number;
  rumbleTone: number;
  sidechainTrigger: boolean;
  steps: number[];
}

export interface HiHatParams {
  closedIndex: number;
  openIndex: number;
  openness: number;
  movement: number;
  brightness: number;
  closedOpenBlend: number;
  euclideanEnabled: boolean;
  euclideanHits: number;
  euclideanSteps: number;
  euclideanRotate: number;
  stereoDrift: number;
  hpTrim: number;
  steps: number[];
}

export interface SnareParams {
  soundKind: 'clap909' | 'indSnare' | 'rim' | 'metal';
  sampleIndex: number;
  snap: number;
  space: number;
  fill: number;
  bpTone: number;
  pitch: number;
  autoBuildRoll: boolean;
  steps: number[];
}

export interface Acid303Step {
  active: boolean;
  degree: number;
  accent: boolean;
  slide: boolean;
}

export interface Acid303Params {
  wave: 'sawtooth' | 'square';
  tone: number;
  bite: number;
  drive: number;
  envDepth: number;
  decay: number;
  slideDensity: number;
  octave: 1 | 2 | 3;
  duckDepth: number;
  steps: Acid303Step[];
}

export interface SubBassStep {
  active: boolean;
  degree: number;
}

export interface SubBassParams {
  groove: 'offbeat' | 'rolling16' | 'hypnotic';
  weight: number;
  tone: number;
  duck: number;
  subSawBlend: number;
  decay: number;
  barTranspose: boolean;
  steps: SubBassStep[];
}

export interface DarkPadParams {
  mode: 'drone' | 'dubChord' | 'warehouseStab';
  darkness: number;
  space: number;
  motion: number;
  progressionId: 'fm9_drone' | 'dub_minor' | 'berlin_tension' | 'hypnotic_fifth' | 'dub_m9';
  attack: number;
  release: number;
  stabHits: number;
  detune: number;
  hpTrim: number;
  duckDepth: number;
}

export interface FilterFxParams {
  mode: 'lowpass' | 'highpass' | 'bandpass';
  tone: number;
  resonance: number;
  autoMove: number;
}

export interface FilterRiserFxParams {
  shape: 'openUp' | 'closeDown' | 'tensionRise';
  startHz: number;
  endHz: number;
  noiseLift: number;
}

export interface RumbleFxParams {
  subLevel: number;
  roomSize: number;
  tone: number;
  dryPass: boolean;
}

export interface TapeDelayFxParams {
  sync: '3/16' | '1/8' | '1/4' | '3/8';
  echoes: number;
  mix: number;
  darkness: number;
}

export interface HallSpaceFxParams {
  size: number;
  mix: number;
  lowCutHz: number;
}

export interface DriveChopFxParams {
  grit: number;
  chop: 'off' | '8th' | '16th' | 'stutter';
  mix: number;
}

export interface SoundNodeBase<T extends SoundNodeType, P> {
  id: string;
  kind: 'sound';
  soundType: T;
  role: MusicalRole;
  label: string;
  presetId: string;
  orbitId: number;
  position: NodePosition;
  expanded: boolean;
  muted: boolean;
  solo: boolean;
  /** Track volume in dB, -24..+6. Optional: absent means 0 dB, so older saves load unchanged. */
  level?: number;
  params: P;
}

export type KickSoundNode = SoundNodeBase<'kick', KickParams>;
export type HiHatSoundNode = SoundNodeBase<'hihat', HiHatParams>;
export type SnareSoundNode = SoundNodeBase<'snare', SnareParams>;
export type Acid303SoundNode = SoundNodeBase<'acid303', Acid303Params>;
export type SubBassSoundNode = SoundNodeBase<'subBass', SubBassParams>;
export type DarkPadSoundNode = SoundNodeBase<'darkPad', DarkPadParams>;

export type SoundNode =
  | KickSoundNode
  | HiHatSoundNode
  | SnareSoundNode
  | Acid303SoundNode
  | SubBassSoundNode
  | DarkPadSoundNode;

export interface FxNodeBase<T extends FxNodeType, P> {
  id: string;
  kind: 'fx';
  fxType: T;
  label: string;
  presetId: string;
  position: NodePosition;
  bypassed: boolean;
  params: P;
}

export type FilterFxNode = FxNodeBase<'filter', FilterFxParams>;
export type FilterRiserFxNode = FxNodeBase<'filterRiser', FilterRiserFxParams>;
export type RumbleFxNode = FxNodeBase<'rumble', RumbleFxParams>;
export type TapeDelayFxNode = FxNodeBase<'tapeDelay', TapeDelayFxParams>;
export type HallSpaceFxNode = FxNodeBase<'hallSpace', HallSpaceFxParams>;
export type DriveChopFxNode = FxNodeBase<'driveChop', DriveChopFxParams>;

export type FxNode =
  | FilterFxNode
  | FilterRiserFxNode
  | RumbleFxNode
  | TapeDelayFxNode
  | HallSpaceFxNode
  | DriveChopFxNode;

export interface StageNode {
  id: string;
  kind: 'stage';
  stageKind: StageKind;
  label: string;
  bars: StageBars;
  position: NodePosition;
}

export interface MasterNode {
  id: string;
  kind: 'master';
  label: string;
  gain: number;
  position: NodePosition;
}

export type StudioNode = SoundNode | FxNode | StageNode | MasterNode;

export interface StudioEdge {
  id: string;
  source: string;
  target: string;
}

export interface PatchDocument {
  schemaVersion: 1;
  meta: PatchMeta;
  transport: TransportConfig;
  stageOrder: string[];
  /** Optional visual row order. Older projects fall back to sounds, then independent FX. */
  trackOrder?: string[];
  nodes: StudioNode[];
  edges: StudioEdge[];
}

export const SOUND_TYPE_TO_ROLE: Record<SoundNodeType, MusicalRole> = {
  kick: 'pulse',
  hihat: 'top',
  snare: 'perc',
  acid303: 'bass',
  subBass: 'bass',
  darkPad: 'space',
};

export const STAGE_RECOMMENDED_ROLES: Record<StageKind, readonly (MusicalRole | 'tension')[]> = {
  intro: ['pulse', 'top', 'space'],
  build: ['pulse', 'top', 'perc', 'tension'],
  main: ['pulse', 'top', 'perc', 'bass', 'space'],
  break: ['space', 'top', 'tension'],
  outro: ['pulse', 'top', 'space'],
  custom: ['pulse', 'top', 'perc', 'bass', 'space'],
};

const VALID_SCALES = new Set<string>(['minor', 'phrygian', 'dorian', 'harmonicMinor']);
const VALID_ROOT_NOTES = new Set<string>([
  'C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B',
]);
const VALID_ROLES = new Set<string>(['pulse', 'top', 'perc', 'bass', 'space']);
const VALID_SOUND_TYPES = new Set<string>([
  'kick', 'hihat', 'snare', 'acid303', 'subBass', 'darkPad',
]);
const VALID_FX_TYPES = new Set<string>([
  'filter', 'filterRiser', 'rumble', 'tapeDelay', 'hallSpace', 'driveChop',
]);
const VALID_STAGE_KINDS = new Set<string>([
  'intro', 'build', 'main', 'break', 'outro', 'custom',
]);
const VALID_STAGE_BARS = new Set<number>([4, 8, 16, 32]);
const VALID_STAGE_QUANTIZE = new Set<string>(['bar', 'beat', 'instant']);
const VALID_EDIT_QUANTIZE = new Set<string>(['beat', 'instant']);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function hasCycle(edges: StudioEdge[]): boolean {
  const outgoing = new Map<string, string[]>();
  for (const edge of edges) {
    let list = outgoing.get(edge.source);
    if (!list) {
      list = [];
      outgoing.set(edge.source, list);
    }
    list.push(edge.target);
  }

  // 0 = unvisited, 1 = visiting, 2 = visited
  const state = new Map<string, number>();

  const dfs = (nodeId: string): boolean => {
    state.set(nodeId, 1);
    const nexts = outgoing.get(nodeId);
    if (nexts) {
      for (const nextId of nexts) {
        const nextState = state.get(nextId) ?? 0;
        if (nextState === 1) return true;
        if (nextState === 0 && dfs(nextId)) return true;
      }
    }
    state.set(nodeId, 2);
    return false;
  };

  for (const nodeId of outgoing.keys()) {
    if ((state.get(nodeId) ?? 0) === 0 && dfs(nodeId)) {
      return true;
    }
  }
  return false;
}

export function validatePatchDocument(
  raw: unknown,
): { ok: true; doc: PatchDocument } | { ok: false; error: string } {
  if (!isPlainObject(raw)) {
    return { ok: false, error: 'PatchDocument must be an object' };
  }

  if (raw.schemaVersion !== 1) {
    return { ok: false, error: 'Unsupported or missing schemaVersion (expected 1)' };
  }

  if (!isPlainObject(raw.meta)) {
    return { ok: false, error: 'meta must be an object' };
  }
  const { meta } = raw;
  if (!isNonEmptyString(meta.name)) {
    return { ok: false, error: 'meta.name must be a non-empty string' };
  }
  if (!isFiniteNumber(meta.bpm) || meta.bpm < 40 || meta.bpm > 240) {
    return { ok: false, error: 'meta.bpm must be a finite number in [40, 240]' };
  }
  if (typeof meta.rootNote !== 'string' || !VALID_ROOT_NOTES.has(meta.rootNote)) {
    return { ok: false, error: 'meta.rootNote must be a valid root note' };
  }
  if (typeof meta.scale !== 'string' || !VALID_SCALES.has(meta.scale)) {
    return { ok: false, error: 'meta.scale must be a valid scale name' };
  }
  if (!isFiniteNumber(meta.swing) || meta.swing < 0 || meta.swing > 1) {
    return { ok: false, error: 'meta.swing must be a finite number in [0, 1]' };
  }
  if (typeof meta.autoSidechain !== 'boolean') {
    return { ok: false, error: 'meta.autoSidechain must be a boolean' };
  }

  if (!isPlainObject(raw.transport)) {
    return { ok: false, error: 'transport must be an object' };
  }
  const { transport } = raw;
  if (transport.playMode !== 'loop' && transport.playMode !== 'flow') {
    return { ok: false, error: 'transport.playMode must be loop or flow' };
  }
  if (!isNonEmptyString(transport.activeStageId)) {
    return { ok: false, error: 'transport.activeStageId must be a non-empty string' };
  }
  if (
    typeof transport.stageQuantize !== 'string' ||
    !VALID_STAGE_QUANTIZE.has(transport.stageQuantize)
  ) {
    return { ok: false, error: 'transport.stageQuantize must be bar, beat, or instant' };
  }
  if (
    typeof transport.editQuantize !== 'string' ||
    !VALID_EDIT_QUANTIZE.has(transport.editQuantize)
  ) {
    return { ok: false, error: 'transport.editQuantize must be beat or instant' };
  }

  if (!Array.isArray(raw.nodes)) {
    return { ok: false, error: 'nodes must be an array' };
  }

  const nodeById = new Map<string, StudioNode>();
  const orbitIds = new Set<number>();
  for (let i = 0; i < raw.nodes.length; i++) {
    const node = raw.nodes[i];
    if (!isPlainObject(node)) {
      return { ok: false, error: `nodes[${i}] must be an object` };
    }
    if (!isNonEmptyString(node.id)) {
      return { ok: false, error: `nodes[${i}].id must be a non-empty string` };
    }
    if (nodeById.has(node.id)) {
      return { ok: false, error: `Duplicate node id: ${node.id}` };
    }
    if (typeof node.label !== 'string') {
      return { ok: false, error: `nodes[${i}].label must be a string` };
    }
    if (
      !isPlainObject(node.position) ||
      !isFiniteNumber(node.position.x) ||
      !isFiniteNumber(node.position.y)
    ) {
      return { ok: false, error: `nodes[${i}].position must have finite x and y` };
    }

    switch (node.kind) {
      case 'sound': {
        if (typeof node.soundType !== 'string' || !VALID_SOUND_TYPES.has(node.soundType)) {
          return { ok: false, error: `Invalid soundType on node ${node.id}` };
        }
        if (typeof node.role !== 'string' || !VALID_ROLES.has(node.role)) {
          return { ok: false, error: `Invalid role on node ${node.id}` };
        }
        if (typeof node.presetId !== 'string') {
          return { ok: false, error: `Invalid presetId on node ${node.id}` };
        }
        if (!isFiniteNumber(node.orbitId) || !Number.isInteger(node.orbitId) || node.orbitId < 0 || node.orbitId > 4095 || orbitIds.has(node.orbitId)) {
          return { ok: false, error: `Invalid orbitId on node ${node.id}` };
        }
        orbitIds.add(node.orbitId);
        if (
          typeof node.expanded !== 'boolean' ||
          typeof node.muted !== 'boolean' ||
          typeof node.solo !== 'boolean'
        ) {
          return { ok: false, error: `Invalid boolean flags on sound node ${node.id}` };
        }
        if (node.level !== undefined && !isValidSoundLevel(node.level)) {
          return { ok: false, error: `Invalid level on sound node ${node.id} (expected -24..6 dB)` };
        }
        if (!isPlainObject(node.params)) {
          return { ok: false, error: `params must be an object on sound node ${node.id}` };
        }
        const soundError = parameterError('sound', node.soundType as SoundNodeType, node.params);
        if (soundError) return { ok: false, error: `${soundError} on node ${node.id}` };
        break;
      }
      case 'fx': {
        if (typeof node.fxType !== 'string' || !VALID_FX_TYPES.has(node.fxType)) {
          return { ok: false, error: `Invalid fxType on node ${node.id}` };
        }
        if (typeof node.presetId !== 'string') {
          return { ok: false, error: `Invalid presetId on node ${node.id}` };
        }
        if (typeof node.bypassed !== 'boolean') {
          return { ok: false, error: `Invalid bypassed flag on fx node ${node.id}` };
        }
        if (!isPlainObject(node.params)) {
          return { ok: false, error: `params must be an object on fx node ${node.id}` };
        }
        const fxError = parameterError('fx', node.fxType as FxNodeType, node.params);
        if (fxError) return { ok: false, error: `${fxError} on node ${node.id}` };
        break;
      }
      case 'stage': {
        if (typeof node.stageKind !== 'string' || !VALID_STAGE_KINDS.has(node.stageKind)) {
          return { ok: false, error: `Invalid stageKind on node ${node.id}` };
        }
        if (typeof node.bars !== 'number' || !VALID_STAGE_BARS.has(node.bars)) {
          return { ok: false, error: `Invalid bars on stage node ${node.id}` };
        }
        break;
      }
      case 'master': {
        if (!isFiniteNumber(node.gain) || node.gain < 0 || node.gain > 2) {
          return { ok: false, error: `Invalid gain on master node ${node.id}` };
        }
        break;
      }
      default:
        return { ok: false, error: `Invalid node kind on node ${String(node.id)}` };
    }

    nodeById.set(node.id, node as unknown as StudioNode);
  }

  if (raw.trackOrder !== undefined) {
    if (!Array.isArray(raw.trackOrder)) return { ok: false, error: 'trackOrder must be an array' };
    const seen = new Set<string>();
    for (const id of raw.trackOrder) {
      if (typeof id !== 'string' || seen.has(id)) return { ok: false, error: 'trackOrder must contain unique card IDs' };
      const node = nodeById.get(id);
      if (!node || (node.kind !== 'sound' && node.kind !== 'fx')) return { ok: false, error: 'trackOrder references an invalid sound or FX card' };
      seen.add(id);
    }
  }

  if (!Array.isArray(raw.stageOrder) || raw.stageOrder.length === 0) {
    return { ok: false, error: 'stageOrder must be a non-empty array' };
  }

  const seenStageIds = new Set<string>();
  for (let i = 0; i < raw.stageOrder.length; i++) {
    const stageId = raw.stageOrder[i];
    if (!isNonEmptyString(stageId)) {
      return { ok: false, error: `stageOrder[${i}] must be a non-empty string` };
    }
    if (seenStageIds.has(stageId)) {
      return { ok: false, error: `Duplicate stageId in stageOrder: ${stageId}` };
    }
    const stageNode = nodeById.get(stageId);
    if (!stageNode || stageNode.kind !== 'stage') {
      return { ok: false, error: `stageOrder references invalid or non-stage node: ${stageId}` };
    }
    seenStageIds.add(stageId);
  }

  if (!seenStageIds.has(transport.activeStageId)) {
    return { ok: false, error: 'transport.activeStageId must reference a stage in stageOrder' };
  }

  if (!Array.isArray(raw.edges)) {
    return { ok: false, error: 'edges must be an array' };
  }

  const seenEdgeIds = new Set<string>();
  const seenEdgePairs = new Set<string>();
  const validatedEdges: StudioEdge[] = [];

  for (let i = 0; i < raw.edges.length; i++) {
    const edge = raw.edges[i];
    if (!isPlainObject(edge)) {
      return { ok: false, error: `edges[${i}] must be an object` };
    }
    if (!isNonEmptyString(edge.id)) {
      return { ok: false, error: `edges[${i}].id must be a non-empty string` };
    }
    if (seenEdgeIds.has(edge.id)) {
      return { ok: false, error: `Duplicate edge id: ${edge.id}` };
    }
    if (!isNonEmptyString(edge.source) || !isNonEmptyString(edge.target)) {
      return { ok: false, error: `edges[${i}] must have valid source and target` };
    }
    if (edge.source === edge.target) {
      return { ok: false, error: `Self-loop edge is not allowed on ${edge.source}` };
    }
    const sourceNode = nodeById.get(edge.source);
    const targetNode = nodeById.get(edge.target);
    if (!sourceNode || !targetNode) {
      return { ok: false, error: `Edge ${edge.id} references missing node` };
    }
    if (
      (sourceNode.kind !== 'sound' && sourceNode.kind !== 'fx') ||
      (targetNode.kind !== 'fx' && targetNode.kind !== 'stage')
    ) {
      return {
        ok: false,
        error: `Edge ${edge.id} has disallowed endpoint kinds: ${sourceNode.kind} -> ${targetNode.kind}`,
      };
    }
    const pairKey = `${edge.source}->${edge.target}`;
    if (seenEdgePairs.has(pairKey)) {
      return { ok: false, error: `Duplicate edge connection: ${pairKey}` };
    }

    seenEdgeIds.add(edge.id);
    seenEdgePairs.add(pairKey);
    validatedEdges.push({ id: edge.id, source: edge.source, target: edge.target });
  }

  if (hasCycle(validatedEdges)) {
    return { ok: false, error: 'edges contain a directed cycle' };
  }

  return { ok: true, doc: raw as unknown as PatchDocument };
}
