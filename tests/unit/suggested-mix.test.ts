import { describe, expect, it } from 'vitest';
import { drawerItemsForTab, missingRolesForStage } from '../../src/components/drawer/preset-catalog';
import { parseSongContext, songContextFor, songContextKey } from '../../src/components/drawer/suggested-context';
import { cachedTopology } from '../../src/components/graph/topology-cache';
import type { PatchDocument, SoundNodeType, StageKind, StageNode } from '../../src/model/schema';
import { getPresetById } from '../../src/presets/sound-presets';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';
import { EMPTY_SONG, SUGGESTED_LIMIT, getSuggestedMix, type SuggestedEntry } from '../../src/presets/suggested-mix';

const rig = (id: string): PatchDocument => {
  const found = STARTER_RIGS.find((r) => r.id === id);
  if (!found) throw new Error(`no rig ${id}`);
  return found.build();
};

function stageOf(doc: PatchDocument, kind: StageKind): StageNode {
  const stage = doc.nodes.find((n): n is StageNode => n.kind === 'stage' && n.stageKind === kind);
  if (!stage) throw new Error(`no ${kind}`);
  return stage;
}

function suggestionsFor(doc: PatchDocument, kind: StageKind): SuggestedEntry[] {
  const stage = stageOf(doc, kind);
  const missing = missingRolesForStage(kind, cachedTopology(doc).stageRoles[stage.id] ?? new Set());
  return getSuggestedMix(kind, missing, songContextFor(doc, stage.id));
}

/** Every sound kind an entry brings: a sound preset's own, or the sounds inside a kit. */
function soundTypes(entry: SuggestedEntry): SoundNodeType[] {
  const ids = entry.kind === 'kit' ? entry.presetIds : [entry.id];
  return ids.flatMap((id) => {
    const preset = getPresetById(id);
    return preset?.kind === 'sound' ? [preset.soundType] : [];
  });
}

const kinds = (list: readonly SuggestedEntry[]) => list.map((e) => (e.kind === 'kit' ? 'kit' : e.kind === 'fx' ? 'fx' : e.soundType));

describe('Suggested mix', () => {
  it('MAIN of a full song is a mix, not a row of kicks', () => {
    const list = suggestionsFor(rig('berlin-warehouse'), 'main');
    const types = list.flatMap(soundTypes);
    expect(types).not.toContain('kick');
    for (const type of ['hihat', 'subBass', 'acid303', 'darkPad'] as const) expect(types).toContain(type);
    // No kind of sound shows twice.
    const singles = list.filter((e) => e.kind === 'sound').flatMap(soundTypes);
    expect(new Set(singles).size).toBe(singles.length);
  });

  it('offers a kick only while the song has none', () => {
    const empty = getSuggestedMix('main', ['pulse', 'top', 'perc', 'bass', 'space'], EMPTY_SONG);
    expect(empty.flatMap(soundTypes)).toContain('kick');
    for (const r of STARTER_RIGS.filter((s) => s.id !== 'empty-guided')) {
      for (const kind of ['intro', 'build', 'main', 'break', 'outro'] as const) {
        expect(suggestionsFor(r.build(), kind).flatMap(soundTypes), `${r.id} ${kind}`).not.toContain('kick');
      }
    }
  });

  it('puts the playable sounds first and exactly one effect last', () => {
    for (const r of STARTER_RIGS) {
      for (const kind of ['intro', 'build', 'main', 'break', 'outro'] as const) {
        const list = suggestionsFor(r.build(), kind);
        const fx = list.filter((e) => e.kind === 'fx');
        expect(fx, `${r.id} ${kind}`).toHaveLength(1);
        expect(list[list.length - 1].kind).toBe('fx');
        expect(list.length).toBeLessThanOrEqual(SUGGESTED_LIMIT);
        expect(list.filter((e) => e.kind === 'sound').length).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('keeps the part in mind: kits for the stage first, then what the part is missing', () => {
    expect(getSuggestedMix('build', ['tension'])[0].id).toBe('build-tension');
    expect(getSuggestedMix('break', ['space']).map((e) => e.id)).toContain('atmospheric-break');
    // BREAK of a full song is missing its hats: the first new sound is a hat.
    const doc = rig('berlin-warehouse');
    const firstSound = suggestionsFor(doc, 'break').find((e) => e.kind === 'sound');
    expect(firstSound && soundTypes(firstSound)).toEqual(['hihat']);
  });

  it('picks the effect the part wants: a riser for tension, space for a break', () => {
    const fxOf = (list: SuggestedEntry[]) => list.find((e) => e.kind === 'fx');
    const riser = fxOf(getSuggestedMix('break', ['tension']));
    expect(riser?.kind === 'fx' && riser.fxType).toBe('filterRiser');
    const space = fxOf(getSuggestedMix('break', ['space']));
    expect(space?.kind === 'fx' && space.fxType).toBe('hallSpace');
  });

  it('offers presets the song does not use yet, in the song\'s vibe when it can', () => {
    const doc = rig('hypnotic-minimal');
    const song = songContextFor(doc, stageOf(doc, 'main').id);
    const list = suggestionsFor(doc, 'main');
    const singles = list.filter((e) => e.kind !== 'kit');
    expect(singles.some((e) => song.usedPresetIds.includes(e.id))).toBe(false);
    expect(song.vibe).not.toBeNull();
    const sounds = singles.filter((e) => e.kind === 'sound');
    expect(sounds.filter((e) => e.kind === 'sound' && e.vibe === song.vibe).length).toBeGreaterThanOrEqual(sounds.length - 1);
  });

  it('the drawer reads the same list, and the song context survives its string key', () => {
    const doc = rig('berlin-warehouse');
    const main = stageOf(doc, 'main');
    const key = songContextKey(doc, main.id);
    expect(parseSongContext(key)).toEqual(songContextFor(doc, main.id));
    expect(parseSongContext('')).toEqual(EMPTY_SONG);
    const missing = missingRolesForStage('main', cachedTopology(doc).stageRoles[main.id] ?? new Set());
    expect(drawerItemsForTab('suggested', 'main', missing, parseSongContext(key)).map((i) => i.id)).toEqual(
      suggestionsFor(doc, 'main').map((e) => e.id),
    );
  });

  it('kits never repeat a sound kind as a single card', () => {
    const list = getSuggestedMix('main', ['pulse', 'top', 'perc', 'bass', 'space']);
    const kitTypes = new Set(list.filter((e) => e.kind === 'kit').flatMap(soundTypes));
    const singles = list.filter((e) => e.kind === 'sound').flatMap(soundTypes);
    expect(singles.some((t) => kitTypes.has(t))).toBe(false);
    expect(kinds(list).slice(0, 2)).toEqual(['kit', 'kit']);
  });
});
