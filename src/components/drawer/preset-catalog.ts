import type { SoundNodeType, StageKind } from '../../model/schema';
import { STAGE_RECOMMENDED_ROLES } from '../../model/schema';
import { SOUND_PRESETS, getPresetById, type NodePresetDef } from '../../presets/sound-presets';
import {
  TRANSITION_KITS,
  getSuggestedPresetsForStage,
  type TransitionKitDef,
} from '../../presets/transition-kits';
import { ROLE_WORDS, roleKeyForSound } from '../role-colors';
import { DRAWER_LABELS } from '../ui-labels';

export type DrawerTabId = 'suggested' | 'drums' | 'synth' | 'fx' | 'kits';
export const DRAWER_TABS: readonly DrawerTabId[] = ['suggested', 'drums', 'synth', 'fx', 'kits'];

/** Suggested stays short enough to scan at a glance. */
export const MAX_SUGGESTED = 8;

const DRUM_TYPES: readonly SoundNodeType[] = ['kick', 'hihat', 'snare'];
const SYNTH_TYPES: readonly SoundNodeType[] = ['acid303', 'subBass', 'darkPad'];

export type DrawerItemKind = 'sound' | 'fx' | 'kit';
type StageRole = (typeof STAGE_RECOMMENDED_ROLES)[StageKind][number];

export interface DrawerItem {
  id: string;
  kind: DrawerItemKind;
  name: string;
  description: string;
  tag: string;
  /** The sound preset a 1-bar preview plays; FX shape other sounds, so they have none. */
  previewPresetId: string | null;
}

function kitPreviewId(kit: TransitionKitDef): string | null {
  return kit.presetIds.find((id) => getPresetById(id)?.kind === 'sound') ?? null;
}

function presetItem(preset: NodePresetDef): DrawerItem {
  const base = { id: preset.id, name: preset.name, description: preset.description };
  if (preset.kind === 'fx') return { ...base, kind: 'fx', tag: DRAWER_LABELS.fxTag, previewPresetId: null };
  const tag = ROLE_WORDS[roleKeyForSound(preset.soundType, preset.role, preset.params)];
  return { ...base, kind: 'sound', tag, previewPresetId: preset.id };
}

function kitItem(kit: TransitionKitDef): DrawerItem {
  return {
    id: kit.id,
    kind: 'kit',
    name: kit.name,
    description: kit.description,
    tag: DRAWER_LABELS.kitTag,
    previewPresetId: kitPreviewId(kit),
  };
}

function toItem(entry: NodePresetDef | TransitionKitDef): DrawerItem {
  return entry.kind === 'kit' ? kitItem(entry) : presetItem(entry);
}

function soundsOf(types: readonly SoundNodeType[]): DrawerItem[] {
  return SOUND_PRESETS.filter((p) => p.kind === 'sound' && types.includes(p.soundType)).map(presetItem);
}

/** The parts a stage of this kind usually wants that none of its wired sounds play yet. */
export function missingRolesForStage(kind: StageKind, present: ReadonlySet<string>): StageRole[] {
  return STAGE_RECOMMENDED_ROLES[kind].filter((role) => !present.has(role));
}

export function drawerItemsForTab(
  tab: DrawerTabId,
  stageKind: StageKind,
  missingRoles: readonly string[],
): DrawerItem[] {
  switch (tab) {
    case 'suggested':
      return getSuggestedPresetsForStage(stageKind, missingRoles).slice(0, MAX_SUGGESTED).map(toItem);
    case 'drums':
      return soundsOf(DRUM_TYPES);
    case 'synth':
      return soundsOf(SYNTH_TYPES);
    case 'fx':
      return SOUND_PRESETS.filter((p) => p.kind === 'fx').map(presetItem);
    case 'kits':
      return TRANSITION_KITS.map(kitItem);
  }
}

/** A preset or kit by id, as the drawer and the canvas drop see it. */
export function findDrawerItem(id: string): DrawerItem | null {
  const kit = TRANSITION_KITS.find((k) => k.id === id);
  if (kit) return kitItem(kit);
  const preset = getPresetById(id);
  return preset ? presetItem(preset) : null;
}
