// SPDX-License-Identifier: AGPL-3.0-or-later

import type { PatchDocument, SoundNode, SoundNodeType } from '../../model/schema';
import { getPresetById, type TechnoVibe } from '../../presets/sound-presets';
import { EMPTY_SONG, type SongContext } from '../../presets/suggested-mix';
import { cachedTopology } from '../graph/topology-cache';

const unique = <T>(values: readonly T[]): T[] => [...new Set(values)].sort() as T[];

/** The vibe most of these sounds share; a tie goes to the one that came first. */
function mainVibe(sounds: readonly SoundNode[]): TechnoVibe | null {
  const counts = new Map<TechnoVibe, number>();
  for (const sound of sounds) {
    const preset = getPresetById(sound.presetId);
    if (preset?.kind === 'sound') counts.set(preset.vibe, (counts.get(preset.vibe) ?? 0) + 1);
  }
  let best: TechnoVibe | null = null;
  for (const [vibe, count] of counts) if (best === null || count > (counts.get(best) ?? 0)) best = vibe;
  return best;
}

/** What the song and the part in focus already have, for the Suggested list. */
export function songContextFor(doc: PatchDocument, stageId: string | undefined): SongContext {
  const sounds = doc.nodes.filter((n): n is SoundNode => n.kind === 'sound');
  if (sounds.length === 0) return EMPTY_SONG;
  const inPart = stageId ? cachedTopology(doc).activeNodeIdsForStage(stageId) : new Set<string>();
  const partTypes: SoundNodeType[] = sounds.filter((s) => inPart.has(s.id)).map((s) => s.soundType);
  return {
    songSoundTypes: unique(sounds.map((s) => s.soundType)),
    partSoundTypes: unique(partTypes),
    usedPresetIds: unique(sounds.map((s) => s.presetId)),
    vibe: mainVibe(sounds),
  };
}

/** The same context as one string, so the drawer only re-renders when it really changes. */
export function songContextKey(doc: PatchDocument, stageId: string | undefined): string {
  return JSON.stringify(songContextFor(doc, stageId));
}

export function parseSongContext(key: string): SongContext {
  return key ? (JSON.parse(key) as SongContext) : EMPTY_SONG;
}
