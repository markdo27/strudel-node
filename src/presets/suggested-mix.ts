// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The drawer's Suggested list: a short mix for the part in focus and the song around it.
 * The stage's kits first, then one playable sound per kind the kits do not bring (a kick only
 * while the song has none, a hat, a bass, an acid line, a pad or stab, a snare or clap), and
 * one effect last.
 */

import type { FxNodeType, MusicalRole, SoundNodeType, StageKind } from '../model/schema';
import { STAGE_RECOMMENDED_ROLES } from '../model/schema';
import { SOUND_PRESETS, getPresetById, type NodePresetDef, type SoundPresetDef, type TechnoVibe } from './sound-presets';
import { TRANSITION_KITS, type TransitionKitDef } from './transition-kits';

export const SUGGESTED_LIMIT = 8;
const MAX_KITS = 2;

type Role = MusicalRole | 'tension';
export type SuggestedEntry = NodePresetDef | TransitionKitDef;

/** What the song already has. Plain arrays, so the drawer can keep it as one string. */
export interface SongContext {
  /** Sound kinds anywhere in the song. */
  songSoundTypes: readonly SoundNodeType[];
  /** Sound kinds the part in focus plays. */
  partSoundTypes: readonly SoundNodeType[];
  /** Presets the song already uses, so the list offers something new. */
  usedPresetIds: readonly string[];
  /** The vibe most of the song's sounds share, or null for an empty song. */
  vibe: TechnoVibe | null;
}

export const EMPTY_SONG: SongContext = { songSoundTypes: [], partSoundTypes: [], usedPresetIds: [], vibe: null };

/** One kind of sound the list can offer, in the order a techno track usually wants them. */
const SOUND_SLOTS: readonly { type: SoundNodeType; role: MusicalRole }[] = [
  { type: 'kick', role: 'pulse' },
  { type: 'hihat', role: 'top' },
  { type: 'subBass', role: 'bass' },
  { type: 'acid303', role: 'bass' },
  { type: 'darkPad', role: 'space' },
  { type: 'snare', role: 'perc' },
];

/** The effect each kind of part wants most; a part missing tension gets a riser instead. */
const STAGE_FX: Record<StageKind, FxNodeType> = {
  intro: 'filter',
  build: 'filterRiser',
  main: 'tapeDelay',
  break: 'hallSpace',
  outro: 'filterRiser',
  custom: 'tapeDelay',
};

function rolePriority(stageKind: StageKind, missingRoles: readonly string[]): Map<string, number> {
  const roles = missingRoles.length > 0 ? missingRoles : STAGE_RECOMMENDED_ROLES[stageKind];
  const priority = new Map<string, number>();
  roles.forEach((role, index) => {
    if (!priority.has(role)) priority.set(role, index);
  });
  return priority;
}

const bestRank = (roles: readonly Role[], priority: Map<string, number>) =>
  Math.min(...roles.map((role) => priority.get(role) ?? Number.POSITIVE_INFINITY));

function kitSoundTypes(kit: TransitionKitDef): SoundNodeType[] {
  return kit.presetIds.flatMap((id) => {
    const preset = getPresetById(id);
    return preset?.kind === 'sound' ? [preset.soundType] : [];
  });
}

function pickKits(stageKind: StageKind, priority: Map<string, number>, song: SongContext): TransitionKitDef[] {
  const songHasKick = song.songSoundTypes.includes('kick');
  return TRANSITION_KITS.filter(
    (kit) =>
      kit.targetStageKinds.includes(stageKind) &&
      kit.addsRoles.some((role) => priority.has(role)) &&
      !(songHasKick && kitSoundTypes(kit).includes('kick')),
  )
    .map((kit, index) => ({ kit, rank: bestRank(kit.addsRoles, priority), index }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .slice(0, MAX_KITS)
    .map(({ kit }) => kit);
}

/** The first preset of this kind the song does not use yet, its own vibe first. */
function pickSound(type: SoundNodeType, song: SongContext, taken: ReadonlySet<string>): SoundPresetDef | null {
  const fresh = SOUND_PRESETS.filter(
    (p): p is SoundPresetDef => p.kind === 'sound' && p.soundType === type && !taken.has(p.id),
  );
  return fresh.find((p) => p.vibe === song.vibe) ?? fresh[0] ?? null;
}

/** One sound per kind the kits do not bring already; no kick while the song has one. */
function pickSounds(
  priority: Map<string, number>,
  song: SongContext,
  kits: readonly TransitionKitDef[],
  taken: ReadonlySet<string>,
): SoundPresetDef[] {
  const songHasKick = song.songSoundTypes.includes('kick');
  const fromKits = new Set(kits.flatMap(kitSoundTypes));
  return SOUND_SLOTS.filter((slot) => !fromKits.has(slot.type) && !(slot.type === 'kick' && songHasKick))
    .map((slot, index) => ({
      slot,
      index,
      // Kinds the part does not play yet come first, then the roles the part is missing.
      inPart: song.partSoundTypes.includes(slot.type) ? 1 : 0,
      rank: priority.get(slot.role) ?? Number.POSITIVE_INFINITY,
    }))
    .sort((a, b) => a.inPart - b.inPart || a.rank - b.rank || a.index - b.index)
    .map(({ slot }) => pickSound(slot.type, song, taken))
    .filter((preset): preset is SoundPresetDef => preset !== null);
}

function pickFx(stageKind: StageKind, priority: Map<string, number>, taken: ReadonlySet<string>): NodePresetDef | null {
  const fxType: FxNodeType = priority.has('tension') ? 'filterRiser' : STAGE_FX[stageKind];
  const fresh = SOUND_PRESETS.filter((p) => p.kind === 'fx' && p.fxType === fxType && !taken.has(p.id));
  return fresh[0] ?? null;
}

/** The Suggested list for a part of this kind, given the parts it is missing and the song. */
export function getSuggestedMix(
  stageKind: StageKind,
  missingRoles: readonly string[],
  song: SongContext = EMPTY_SONG,
): SuggestedEntry[] {
  const priority = rolePriority(stageKind, missingRoles);
  const kits = pickKits(stageKind, priority, song);
  const taken = new Set([...song.usedPresetIds, ...kits.flatMap((kit) => kit.presetIds)]);
  const fx = pickFx(stageKind, priority, taken);
  const room = SUGGESTED_LIMIT - kits.length - (fx ? 1 : 0);
  const sounds = pickSounds(priority, song, kits, taken).slice(0, Math.max(0, room));
  return [...kits, ...sounds, ...(fx ? [fx] : [])];
}
