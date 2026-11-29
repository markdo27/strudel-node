import type { SoundNodeType, StageKind } from '../../model/schema';
import { STAGE_RECOMMENDED_ROLES } from '../../model/schema';
import { SOUND_PRESETS, getPresetById, type NodePresetDef } from '../../presets/sound-presets';
import { SUGGESTED_LIMIT, getSuggestedMix, type SongContext } from '../../presets/suggested-mix';
import { TRANSITION_KITS, type TransitionKitDef } from '../../presets/transition-kits';
import { ROLE_WORDS, roleKeyForSound, type RoleKey } from '../role-colors';
import { DRAWER_LABELS } from '../ui-labels';

export type DrawerTabId = 'suggested' | 'drums' | 'synth' | 'fx' | 'kits';
export const DRAWER_TABS: readonly DrawerTabId[] = ['suggested', 'drums', 'synth', 'fx', 'kits'];

/** Suggested stays short enough to scan at a glance. */
export const MAX_SUGGESTED = SUGGESTED_LIMIT;

/** Drum machines go under Drums; every other sound, including any new kind, goes under Synth. */
const DRUM_TYPES: readonly SoundNodeType[] = ['kick', 'hihat', 'snare'];

export type DrawerItemKind = 'sound' | 'fx' | 'kit';
/** The small heading a row sits under: its role, or kit. */
export type DrawerGroup = RoleKey | 'kit';
type StageRole = (typeof STAGE_RECOMMENDED_ROLES)[StageKind][number];

export interface DrawerItem {
  id: string;
  kind: DrawerItemKind;
  name: string;
  description: string;
  tag: string;
  /** The sound preset a 1-bar preview plays; FX shape other sounds, so they have none. */
  previewPresetId: string | null;
  group: DrawerGroup;
  /** Extra words search matches on besides the name, tag and description (type, role, vibe). */
  keywords: string;
}

function kitPreviewId(kit: TransitionKitDef): string | null {
  return kit.presetIds.find((id) => getPresetById(id)?.kind === 'sound') ?? null;
}

function presetItem(preset: NodePresetDef): DrawerItem {
  const base = { id: preset.id, name: preset.name, description: preset.description };
  if (preset.kind === 'fx') {
    const keywords = `${preset.fxType} ${preset.vibe}`;
    return { ...base, kind: 'fx', tag: DRAWER_LABELS.fxTag, previewPresetId: null, group: 'fx', keywords };
  }
  const group = roleKeyForSound(preset.soundType, preset.role, preset.params);
  const keywords = `${preset.soundType} ${preset.role} ${preset.vibe}`;
  return { ...base, kind: 'sound', tag: ROLE_WORDS[group], previewPresetId: preset.id, group, keywords };
}

function kitItem(kit: TransitionKitDef): DrawerItem {
  return {
    id: kit.id,
    kind: 'kit',
    name: kit.name,
    description: kit.description,
    tag: DRAWER_LABELS.kitTag,
    previewPresetId: kitPreviewId(kit),
    group: 'kit',
    keywords: kit.addsRoles.join(' '),
  };
}

function toItem(entry: NodePresetDef | TransitionKitDef): DrawerItem {
  return entry.kind === 'kit' ? kitItem(entry) : presetItem(entry);
}

function soundsWhere(drums: boolean): DrawerItem[] {
  return SOUND_PRESETS.filter((p) => p.kind === 'sound' && DRUM_TYPES.includes(p.soundType) === drums).map(
    presetItem,
  );
}

/** Every preset and kit, in catalog order: what search looks through from Suggested. */
export function allDrawerItems(): DrawerItem[] {
  return [...SOUND_PRESETS.map(presetItem), ...TRANSITION_KITS.map(kitItem)];
}

/** The parts a stage of this kind usually wants that none of its wired sounds play yet. */
export function missingRolesForStage(kind: StageKind, present: ReadonlySet<string>): StageRole[] {
  return STAGE_RECOMMENDED_ROLES[kind].filter((role) => !present.has(role));
}

export function drawerItemsForTab(
  tab: DrawerTabId,
  stageKind: StageKind,
  missingRoles: readonly string[],
  song?: SongContext,
): DrawerItem[] {
  switch (tab) {
    case 'suggested':
      return getSuggestedMix(stageKind, missingRoles, song).map(toItem);
    case 'drums':
      return soundsWhere(true);
    case 'synth':
      return soundsWhere(false);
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
