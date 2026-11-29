import type { FxNode, PatchDocument, SoundNode, StageNode } from '../model/schema';
import { analyzeTopology } from '../model/topology';
import { formatChain } from './pretty';
import { compileSoundVoice, type VoiceCompileOptions } from './voice-builders';
import { partHeader, voiceComment } from './voice-labels';

export interface CompiledStagePlan {
  stageId: string;
  bars: number;
  code: string;
  activeSoundIds: string[];
  isSilent: boolean;
}

export interface CompiledTrackExport {
  soundNodeId: string;
  code: string;
  totalBars: number;
  isSilent: boolean;
  stageActiveFlags: { stageId: string; bars: number; active: boolean }[];
}

/**
 * How code is written out. The default is the code the engine runs. `display` is the readable
 * version for the CODE panel: a comment above each sound, one method per line on long chains,
 * no `_nodeId` tags. Both give the same notes (tests/unit/code-display.test.ts).
 */
export interface CodeStyle {
  display?: boolean;
}

function chainsUseFx(
  chains: readonly (readonly string[])[],
  nodeById: ReadonlyMap<string, unknown>,
  fxType: FxNode['fxType'],
): boolean {
  return chains.some((chain) =>
    chain.some((fxId) => {
      const fx = nodeById.get(fxId) as FxNode | undefined;
      return fx?.kind === 'fx' && fx.fxType === fxType && !fx.bypassed;
    }),
  );
}

/** Voice options that depend on the FX the sound runs through in one stage. */
function voiceOptionsForChains(
  node: SoundNode,
  chains: readonly (readonly string[])[],
  nodeById: ReadonlyMap<string, unknown>,
  stageBars: number,
  stageKind?: StageNode['stageKind'],
  style: CodeStyle = {},
): VoiceCompileOptions {
  return {
    stageBars,
    stageKind,
    display: style.display === true,
    suppressInternalRumble: node.soundType === 'kick' && chainsUseFx(chains, nodeById, 'rumble'),
    suppressInternalRoom: node.soundType === 'darkPad' && chainsUseFx(chains, nodeById, 'hallSpace'),
  };
}

function fmtCycle(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  const rounded = Number(safe.toFixed(4));
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

function indentLines(text: string, prefix = '  '): string {
  return text
    .split('\n')
    .map((line) => `${prefix}${line}`)
    .join('\n');
}

export function getAudibleSoundIds(doc: PatchDocument): ReadonlySet<string> {
  const soundNodes = doc.nodes.filter((n): n is SoundNode => n.kind === 'sound');
  const anySolo = soundNodes.some((s) => s.solo);
  const audible = new Set<string>();

  for (const sound of soundNodes) {
    if (sound.muted) continue;
    if (anySolo && !sound.solo) continue;
    audible.add(sound.id);
  }

  return audible;
}

function compileStageVoices(
  doc: PatchDocument,
  stageId: string,
  stageBars: number,
  audibleIds: ReadonlySet<string>,
  topology: ReturnType<typeof analyzeTopology>,
  style: CodeStyle,
): { activeSoundIds: string[]; voiceExprs: string[] } {
  const stagePaths = topology.pathsByStage[stageId] ?? [];
  const nodeById = new Map(doc.nodes.map((n) => [n.id, n]));
  const stageNode = nodeById.get(stageId);
  const stageKind = stageNode?.kind === 'stage' ? stageNode.stageKind : undefined;

  const pathsBySound = new Map<string, string[][]>();
  for (const path of stagePaths) {
    if (path.soundNodeId === null) continue;
    if (!audibleIds.has(path.soundNodeId)) continue;
    let chains = pathsBySound.get(path.soundNodeId);
    if (!chains) {
      chains = [];
      pathsBySound.set(path.soundNodeId, chains);
    }
    chains.push(path.fxChainIds);
  }

  const activeSoundIds: string[] = [];
  const voiceExprs: string[] = [];

  for (const node of doc.nodes) {
    if (node.kind !== 'sound') continue;
    const chains = pathsBySound.get(node.id);
    if (!chains || chains.length === 0) continue;

    const compiled = compileSoundVoice(
      node,
      doc.meta,
      voiceOptionsForChains(node, chains, nodeById, stageBars, stageKind, style),
    );

    if (compiled === 'silence') continue;

    activeSoundIds.push(node.id);
    voiceExprs.push(style.display ? `${voiceComment(node)}\n${formatChain(compiled)}` : compiled);
  }

  return { activeSoundIds, voiceExprs };
}

export function compileStageForLive(
  doc: PatchDocument,
  stageId: string,
  stageEntryCycle = 0,
  style: CodeStyle = {},
): CompiledStagePlan {
  const stageNode = doc.nodes.find(
    (n): n is StageNode => n.kind === 'stage' && n.id === stageId,
  );
  const bars = stageNode?.bars ?? 16;

  if (!stageNode) {
    return {
      stageId,
      bars,
      code: 'silence',
      activeSoundIds: [],
      isSilent: true,
    };
  }

  const audibleIds = getAudibleSoundIds(doc);
  const topology = analyzeTopology(doc);
  const { activeSoundIds, voiceExprs } = compileStageVoices(
    doc,
    stageId,
    bars,
    audibleIds,
    topology,
    style,
  );

  if (voiceExprs.length === 0) {
    return {
      stageId,
      bars,
      code: 'silence',
      activeSoundIds: [],
      isSilent: true,
    };
  }

  let code =
    voiceExprs.length === 1
      ? voiceExprs[0]
      : `stack(\n${voiceExprs.map((v) => indentLines(v, '  ')).join(',\n')}\n)`;

  if (Number.isFinite(stageEntryCycle) && stageEntryCycle > 0) {
    code = `${code}.late(${fmtCycle(stageEntryCycle)})`;
  }

  return {
    stageId,
    bars,
    code,
    activeSoundIds,
    isSilent: false,
  };
}

export function compileTrackForExport(
  doc: PatchDocument,
  soundNodeId: string,
): CompiledTrackExport {
  const nodeById = new Map(doc.nodes.map((n) => [n.id, n]));
  const soundNode = nodeById.get(soundNodeId);
  const audibleIds = getAudibleSoundIds(doc);
  const topology = analyzeTopology(doc);

  const stageActiveFlags: { stageId: string; bars: number; active: boolean }[] = [];
  const arrangeEntries: string[] = [];
  let totalBars = 0;
  let anyActive = false;

  const isSoundAudible =
    soundNode !== undefined && soundNode.kind === 'sound' && audibleIds.has(soundNodeId);

  for (const stageId of doc.stageOrder) {
    const stageNode = nodeById.get(stageId);
    if (!stageNode || stageNode.kind !== 'stage') continue;

    const bars = stageNode.bars;
    totalBars += bars;

    if (!isSoundAudible) {
      stageActiveFlags.push({ stageId, bars, active: false });
      arrangeEntries.push(`  [${bars}, silence]`);
      continue;
    }

    const paths = (topology.pathsByStage[stageId] ?? []).filter(
      (p) => p.soundNodeId === soundNodeId,
    );

    if (paths.length === 0) {
      stageActiveFlags.push({ stageId, bars, active: false });
      arrangeEntries.push(`  [${bars}, silence]`);
      continue;
    }

    const voiceCode = compileSoundVoice(
      soundNode,
      doc.meta,
      voiceOptionsForChains(soundNode, paths.map((p) => p.fxChainIds), nodeById, bars, stageNode.stageKind),
    );

    if (voiceCode === 'silence') {
      stageActiveFlags.push({ stageId, bars, active: false });
      arrangeEntries.push(`  [${bars}, silence]`);
    } else {
      anyActive = true;
      stageActiveFlags.push({ stageId, bars, active: true });
      arrangeEntries.push(`  [${bars}, ${voiceCode}]`);
    }
  }

  if (!anyActive || totalBars === 0) {
    return {
      soundNodeId,
      code: 'silence',
      totalBars,
      isSilent: true,
      stageActiveFlags,
    };
  }

  const code = `arrange(\n${arrangeEntries.join(',\n')}\n)`;
  return {
    soundNodeId,
    code,
    totalBars,
    isSilent: false,
    stageActiveFlags,
  };
}

interface SongSection {
  label: string;
  bars: number;
  code: string;
  isSilent: boolean;
}

function songHeader(doc: PatchDocument): string {
  const bpm = fmtCycle(doc.meta.bpm);
  return [
    `// Strudel Node Studio - ${doc.meta.name} (${bpm} BPM, ${doc.meta.rootNote} ${doc.meta.scale})`,
    '// Note: FX nodes (Filter, Filter Riser, Rumble, Tape Delay, Hall Space, Drive & Chop)',
    '// run in the Studio WebAudio DSP layer and are not emitted as Strudel overrides.',
    `setcps(${bpm}/60/4);`,
  ].join('\n');
}

function songSections(doc: PatchDocument, style: CodeStyle): SongSection[] {
  const nodeById = new Map(doc.nodes.map((n) => [n.id, n]));
  const sections: SongSection[] = [];
  for (const stageId of doc.stageOrder) {
    const stageNode = nodeById.get(stageId);
    if (!stageNode || stageNode.kind !== 'stage') continue;
    const plan = compileStageForLive(doc, stageId, 0, style);
    sections.push({ label: stageNode.label, bars: plan.bars, code: plan.code, isSilent: plan.isSilent });
  }
  return sections;
}

/** The comment above each part: the plain one for export, a numbered header with its bars for display. */
function sectionComments(sections: readonly SongSection[], style: CodeStyle): string[] {
  let startBar = 1;
  return sections.map((section, index) => {
    const comment = style.display
      ? partHeader(index + 1, section.label, section.bars, startBar)
      : `// ${section.label} (${section.bars} bars)`;
    startBar += section.bars;
    return `  ${comment}`;
  });
}

/** The whole song as one `arrange(...)`. Pass `{ display: true }` for the readable CODE panel version. */
export function compileFullSongPatternCode(doc: PatchDocument, style: CodeStyle = {}): string {
  const header = songHeader(doc);
  const sections = songSections(doc, style);
  if (sections.length === 0 || sections.every((s) => s.isSilent)) {
    return `${header}\n\nsilence`;
  }

  const comments = sectionComments(sections, style);
  const entries = sections.map((section, index) => {
    const comment = comments[index];
    if (section.isSilent) {
      return `${comment}\n  [${section.bars}, silence]`;
    }
    const indentedBody = section.code.includes('\n')
      ? `\n${indentLines(section.code, '    ')}\n  `
      : section.code;
    return `${comment}\n  [${section.bars}, ${indentedBody}]`;
  });

  return `${header}\n\narrange(\n${entries.join(',\n')}\n)`;
}
