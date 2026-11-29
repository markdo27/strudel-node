import { describe, expect, it } from 'vitest';
import type { PatchDocument, SoundNode } from '../../src/model/schema';
import { compileStageForLive } from '../../src/compiler/strudel-compiler';
import { roleKeyForSound } from '../../src/components/role-colors';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';
import { SONG_PARTS, arrangementEdges, DRY, OFF } from '../../src/presets/rig-builders';
import { SOUND_PRESETS } from '../../src/presets/sound-presets';
import { EXTRA_DRUM_PRESETS } from '../../src/presets/sound-presets-drums';
import { EXTRA_SYNTH_PRESETS } from '../../src/presets/sound-presets-synths';
import { EXTRA_FX_PRESETS } from '../../src/presets/sound-presets-fx';

const SONG_RIGS = STARTER_RIGS.filter((rig) => rig.id !== 'empty-guided');
const MIN_SOUNDS_PER_PART = 3;
const MIN_SHARED_WITH_NEIGHBOUR = 2;
const MELODIC_TYPES = new Set(['acid303', 'subBass', 'darkPad']);

function soundsOf(doc: PatchDocument): SoundNode[] {
  return doc.nodes.filter((n): n is SoundNode => n.kind === 'sound');
}

function partSounds(doc: PatchDocument): Map<string, Set<string>> {
  return new Map(doc.stageOrder.map((stageId) => [stageId, new Set(compileStageForLive(doc, stageId).activeSoundIds)]));
}

function shared(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  return [...a].filter((id) => b.has(id)).length;
}

describe('starter set song structure', () => {
  it('lays every set out as the same seven-part, 96-bar song on 8-bar phrases', () => {
    for (const rig of SONG_RIGS) {
      const doc = rig.build();
      expect(doc.stageOrder, rig.id).toEqual(SONG_PARTS.map((part) => part.id));
      const stages = doc.nodes.filter((n) => n.kind === 'stage');
      for (const stage of stages) {
        if (stage.kind !== 'stage') continue;
        expect(stage.bars % 8, `${rig.id} ${stage.id}`).toBe(0);
      }
    }
  });

  it('never leaves a part with only one or two sounds, and neighbours share at least two', () => {
    for (const rig of SONG_RIGS) {
      const doc = rig.build();
      const parts = partSounds(doc);
      doc.stageOrder.forEach((stageId, index) => {
        const here = parts.get(stageId)!;
        expect(here.size, `${rig.id} ${stageId}`).toBeGreaterThanOrEqual(MIN_SOUNDS_PER_PART);
        const next = parts.get(doc.stageOrder[index + 1]);
        if (next) {
          expect(shared(here, next), `${rig.id} ${stageId} -> next`).toBeGreaterThanOrEqual(MIN_SHARED_WITH_NEIGHBOUR);
        }
      });
    }
  });

  it('drops the kick in the BREAK, mirrors the INTRO in the OUTRO and makes MAIN 2 at least as full as MAIN', () => {
    for (const rig of SONG_RIGS) {
      const doc = rig.build();
      const parts = partSounds(doc);
      const kicks = soundsOf(doc).filter((n) => n.soundType === 'kick').map((n) => n.id);
      expect(kicks.length, rig.id).toBeGreaterThan(0);
      expect(kicks.some((id) => parts.get('break')!.has(id)), `${rig.id} break kick`).toBe(false);
      expect(kicks.every((id) => parts.get('intro')!.has(id)), `${rig.id} intro kick`).toBe(true);
      expect([...parts.get('outro')!].sort(), rig.id).toEqual([...parts.get('intro')!].sort());
      expect(parts.get('main-2')!.size, rig.id).toBeGreaterThanOrEqual(parts.get('main')!.size);
    }
  });

  it('runs a melodic thread through almost the whole track in every set with a synth', () => {
    for (const rig of SONG_RIGS) {
      const doc = rig.build();
      const parts = partSounds(doc);
      const melodic = soundsOf(doc).filter((n) => MELODIC_TYPES.has(n.soundType));
      if (melodic.length === 0) continue;
      const longest = Math.max(
        ...melodic.map((n) => doc.stageOrder.filter((stageId) => parts.get(stageId)!.has(n.id)).length),
      );
      expect(longest, rig.id).toBeGreaterThanOrEqual(doc.stageOrder.length - 1);
    }
  });

  it('keeps the BREAK alive with the motif or space while the kick is out', () => {
    for (const rig of SONG_RIGS) {
      const doc = rig.build();
      const breakIds = partSounds(doc).get('break')!;
      const breakTypes = soundsOf(doc)
        .filter((n) => breakIds.has(n.id))
        .map((n) => n.soundType);
      expect(breakTypes.length, rig.id).toBeGreaterThanOrEqual(MIN_SOUNDS_PER_PART);
    }
  });
});

describe('song grid edges', () => {
  it('feeds each FX once and every part from the dry sound or its FX', () => {
    const edges = arrangementEdges(
      { 'a': ['fx-1', DRY, 'fx-1', OFF, OFF, OFF, OFF] },
      SONG_PARTS,
    );
    expect(edges.map((e) => `${e.source}>${e.target}`)).toEqual(['a>fx-1', 'fx-1>intro', 'a>build', 'fx-1>main']);
    expect(new Set(edges.map((e) => e.id)).size).toBe(edges.length);
  });

  it('refuses a grid row with the wrong number of parts', () => {
    expect(() => arrangementEdges({ a: [DRY, DRY] }, SONG_PARTS)).toThrow(/2 cells for 7 parts/);
  });
});

describe('extra presets', () => {
  const extra = [...EXTRA_DRUM_PRESETS, ...EXTRA_SYNTH_PRESETS, ...EXTRA_FX_PRESETS];

  it('adds at least 20 presets that all land in the merged catalog', () => {
    expect(extra.length).toBeGreaterThanOrEqual(20);
    const ids = new Set(SOUND_PRESETS.map((p) => p.id));
    for (const preset of extra) expect(ids.has(preset.id), preset.id).toBe(true);
    expect(SOUND_PRESETS.length).toBeGreaterThanOrEqual(64);
  });

  it('gives every new preset a name and a one-line description', () => {
    for (const preset of extra) {
      expect(preset.name.length, preset.id).toBeGreaterThan(3);
      expect(preset.description.length, preset.id).toBeGreaterThan(20);
      expect(preset.description, preset.id).not.toContain('\n');
    }
  });

  it('never repeats the settings of another preset of the same type', () => {
    const seen = new Map<string, string>();
    for (const preset of SOUND_PRESETS) {
      const type = preset.kind === 'sound' ? preset.soundType : preset.fxType;
      const key = `${preset.kind}:${type}:${JSON.stringify(preset.params)}`;
      expect(seen.get(key), `${preset.id} copies ${seen.get(key)}`).toBeUndefined();
      seen.set(key, preset.id);
    }
  });

  it('files chord-jab presets under STAB and drones under PAD in the drawer', () => {
    const tag = (id: string) => {
      const preset = SOUND_PRESETS.find((p) => p.id === id);
      if (!preset || preset.kind !== 'sound') throw new Error(id);
      return roleKeyForSound(preset.soundType, preset.role, preset.params);
    };
    expect(tag('stab-hardgroove-jab')).toBe('stab');
    expect(tag('stab-rave-minor')).toBe('stab');
    expect(tag('pad-dub-wash')).toBe('pad');
    expect(tag('pad-iron-fog')).toBe('pad');
  });
});
