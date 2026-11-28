import type { FxNodeType, MusicalRole, StageKind } from '../model/schema';
import { STAGE_RECOMMENDED_ROLES } from '../model/schema';
import { SOUND_PRESETS, type NodePresetDef } from './sound-presets';

export interface TransitionKitDef {
  id: string;
  kind: 'kit';
  name: string;
  description: string;
  targetStageKinds: readonly StageKind[];
  addsRoles: readonly (MusicalRole | 'tension')[];
  presetIds: readonly string[];
  wireStrategy: 'chain-to-stage' | 'parallel-to-stage';
}

export const TRANSITION_KITS: readonly TransitionKitDef[] = [
  {
    id: 'build-tension',
    kind: 'kit',
    name: 'Build-Up Tension Kit',
    description: 'Snare roll driving into a sweeping riser for peak drop tension.',
    targetStageKinds: ['build'],
    addsRoles: ['perc', 'tension'],
    presetIds: ['snare-build-roll', 'fx-filter-riser'],
    wireStrategy: 'chain-to-stage',
  },
  {
    id: 'warehouse-rumble',
    kind: 'kit',
    name: 'Warehouse Rumble Pack',
    description: 'Punchy 909 kick paired with a sub-heavy warehouse rumble return.',
    targetStageKinds: ['main', 'intro'],
    addsRoles: ['pulse'],
    presetIds: ['kick-warehouse-909', 'fx-rumble'],
    wireStrategy: 'parallel-to-stage',
  },
  {
    id: 'atmospheric-break',
    kind: 'kit',
    name: 'Atmospheric Break Kit',
    description: 'Brooding minor drone washed through cavernous warehouse space.',
    targetStageKinds: ['break', 'intro'],
    addsRoles: ['space'],
    presetIds: ['pad-fm9-drone', 'fx-hall-space'],
    wireStrategy: 'chain-to-stage',
  },
  {
    id: 'dub-echo-stab',
    kind: 'kit',
    name: 'Dub Techno Echo Stab',
    description: 'Warehouse chord stab cascading through syncopated tape echo.',
    targetStageKinds: ['main', 'break'],
    addsRoles: ['space'],
    presetIds: ['pad-warehouse-stab', 'fx-tape-delay'],
    wireStrategy: 'parallel-to-stage',
  },
];

const FX_ROLE_AFFINITY: Record<FxNodeType, readonly (MusicalRole | 'tension')[]> = {
  filterRiser: ['tension'],
  driveChop: ['tension', 'perc'],
  rumble: ['pulse'],
  hallSpace: ['space'],
  tapeDelay: ['space', 'bass'],
  filter: ['tension', 'bass', 'top'],
};

function presetRoles(preset: NodePresetDef): readonly (MusicalRole | 'tension')[] {
  if (preset.kind === 'sound') {
    return [preset.role];
  }
  return FX_ROLE_AFFINITY[preset.fxType];
}

export function getSuggestedPresetsForStage(
  stageKind: StageKind,
  missingRoles: readonly string[],
): readonly (NodePresetDef | TransitionKitDef)[] {
  const effectiveRoles: readonly string[] =
    missingRoles.length > 0 ? missingRoles : STAGE_RECOMMENDED_ROLES[stageKind];
  const rolePriority = new Map<string, number>();
  effectiveRoles.forEach((role, idx) => {
    if (!rolePriority.has(role)) {
      rolePriority.set(role, idx);
    }
  });

  const matchingKits = TRANSITION_KITS.filter(
    (kit) =>
      kit.targetStageKinds.includes(stageKind) &&
      kit.addsRoles.some((role) => rolePriority.has(role)),
  ).sort((a, b) => {
    const aBest = Math.min(...a.addsRoles.map((r) => rolePriority.get(r) ?? 999));
    const bBest = Math.min(...b.addsRoles.map((r) => rolePriority.get(r) ?? 999));
    return aBest - bBest;
  });

  const matchingPresets = SOUND_PRESETS.filter((preset) =>
    presetRoles(preset).some((role) => rolePriority.has(role)),
  ).sort((a, b) => {
    const aBest = Math.min(...presetRoles(a).map((r) => rolePriority.get(r) ?? 999));
    const bBest = Math.min(...presetRoles(b).map((r) => rolePriority.get(r) ?? 999));
    if (aBest !== bBest) return aBest - bBest;
    if (a.kind !== b.kind) return a.kind === 'sound' ? -1 : 1;
    return 0;
  });

  return [...matchingKits, ...matchingPresets];
}
