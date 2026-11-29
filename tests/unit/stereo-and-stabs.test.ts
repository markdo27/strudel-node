import { beforeAll, describe, expect, it } from 'vitest';
import * as strudelCore from '@strudel/core';
import * as strudelMini from '@strudel/mini';
import * as strudelTonal from '@strudel/tonal';
import { transpiler } from '@strudel/transpiler';
import type { DarkPadSoundNode, PatchDocument, SoundNode } from '../../src/model/schema';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';
import { getPresetById } from '../../src/presets/sound-presets';
import { compileSoundVoice } from '../../src/compiler/voice-builders';
import { compileStageForLive } from '../../src/compiler/strudel-compiler';
import { STEREO_FLOOR_HZ } from '../../src/compiler/motion';
import { TAPE_DELAY_ECHO_HPF_HZ } from '../../src/audio/fx-tape-delay';
import { SCALE_INTERVALS, chordProgressionNotes, noteNameToMidi } from '../../src/model/scales';

function getRig(id: string): PatchDocument {
  const rig = STARTER_RIGS.find((r) => r.id === id);
  if (!rig) throw new Error(`Missing rig ${id}`);
  return rig.build();
}

function sounds(doc: PatchDocument): SoundNode[] {
  return doc.nodes.filter((n): n is SoundNode => n.kind === 'sound');
}

const BASS_TYPES = new Set<SoundNode['soundType']>(['kick', 'subBass', 'acid303']);

beforeAll(async () => {
  await strudelCore.evalScope(strudelCore, strudelMini, strudelTonal, {
    setcps: () => strudelCore.silence,
    setCps: () => strudelCore.silence,
  });
});

describe('stereo: only above the bass', () => {
  it('never pans the kick, sub bass or 303 and keeps everything stereo above 150 Hz', () => {
    expect(TAPE_DELAY_ECHO_HPF_HZ).toBeGreaterThanOrEqual(STEREO_FLOOR_HZ);
    for (const rig of STARTER_RIGS) {
      const doc = rig.build();
      for (const node of sounds(doc)) {
        for (const stageKind of ['build', 'main', 'break'] as const) {
          const code = compileSoundVoice(node, doc.meta, { stageBars: 16, stageKind });
          if (BASS_TYPES.has(node.soundType)) {
            expect(code, `${rig.id}/${node.id}`).not.toContain('.pan(');
            expect(code).not.toContain('.spread(');
          }
          if (node.soundType === 'darkPad' && code !== 'silence') {
            const hpf = Number(/\.hpf\(([\d.]+)\)/.exec(code)?.[1]);
            expect(hpf, `${rig.id}/${node.id}`).toBeGreaterThanOrEqual(STEREO_FLOOR_HZ);
          }
        }
      }
    }
  });

  it('spreads hats and claps across the field, both sides of centre', async () => {
    const cases: [string, string][] = [
      ['berlin-warehouse', 'hat-main'],
      ['acid-peak', 'hat-acid'],
      ['acid-peak', 'clap-acid'],
      ['industrial-90s', 'rim-ind'],
    ];
    for (const [rigId, nodeId] of cases) {
      const doc = getRig(rigId);
      const { pattern } = await strudelCore.evaluate(compileStageForLive(doc, 'main').code, transpiler);
      const pans = (pattern as strudelCore.Pattern)
        .queryArc(0, 2)
        .filter((h) => h.hasOnset() && h.value?._nodeId === nodeId)
        .map((h) => Number(h.value.pan));
      expect(pans.length, `${rigId}/${nodeId}`).toBeGreaterThan(0);
      expect(pans.some((p) => p < 0.5)).toBe(true);
      expect(pans.some((p) => p > 0.5)).toBe(true);
      expect(pans.every((p) => p >= 0 && p <= 1)).toBe(true);
    }
  });
});

describe('mid stab presets', () => {
  it('registers the dub techno and EBM stabs with plain names and descriptions', () => {
    for (const id of ['stab-dub-techno', 'stab-ebm-presence']) {
      const preset = getPresetById(id);
      expect(preset?.kind).toBe('sound');
      if (preset?.kind !== 'sound') return;
      expect(preset.soundType).toBe('darkPad');
      expect(preset.name.length).toBeGreaterThan(3);
      expect(preset.description.length).toBeGreaterThan(20);
    }
  });

  it('plays a mid stab in a drop and the BREAK of at least two starter rigs', async () => {
    const stabIdsOf = (doc: PatchDocument) =>
      sounds(doc).filter((n) => n.presetId?.startsWith('stab-')).map((n) => n.id);
    const playsIn = (doc: PatchDocument, stageId: string, ids: readonly string[]) =>
      compileStageForLive(doc, stageId).activeSoundIds.some((id) => ids.includes(id));
    const stagesOfKind = (doc: PatchDocument, kind: string) =>
      doc.nodes.filter((n) => n.kind === 'stage' && n.stageKind === kind).map((n) => n.id);
    const rigsWithStab = STARTER_RIGS.filter((rig) => {
      const doc = rig.build();
      const stabIds = stabIdsOf(doc);
      if (stabIds.length === 0) return false;
      return (['main', 'break'] as const).every((kind) =>
        stagesOfKind(doc, kind).some((stageId) => playsIn(doc, stageId, stabIds)),
      );
    });
    expect(rigsWithStab.map((r) => r.id)).toEqual(
      expect.arrayContaining(['berlin-warehouse', 'acid-peak', 'industrial-90s']),
    );
    // A stab that only decorates the drops never leaks into the first BUILD, which keeps MAIN
    // clearly louder. A stab that is the thread of the set plays from the INTRO on, filtered.
    for (const rig of rigsWithStab) {
      const doc = rig.build();
      const stabIds = stabIdsOf(doc);
      if (playsIn(doc, 'intro', stabIds)) continue;
      expect(playsIn(doc, 'build', stabIds)).toBe(false);
    }

    const doc = getRig('berlin-warehouse');
    const stab = sounds(doc).find((n): n is DarkPadSoundNode => n.id === 'stab-main')!;
    const code = compileSoundVoice(stab, doc.meta, { stageBars: 16, stageKind: 'main' });
    expect(code).toContain('.spread(');
    const { pattern } = await strudelCore.evaluate(code, transpiler);
    const hits = (pattern as strudelCore.Pattern).queryArc(0, 4).filter((h) => h.hasOnset());
    // Two chord hits per bar, and the chord changes from bar to bar.
    expect(hits.length).toBeGreaterThanOrEqual(8 * 5);
    const chordOf = (bar: number) =>
      hits
        .filter((h) => Math.floor(Number(h.whole!.begin)) === bar)
        .map((h) => String(h.value.note))
        .sort()
        .join(',');
    expect(chordOf(0)).not.toBe(chordOf(1));
  });

  it('keeps every dub m9 chord tone in the key', () => {
    const pitchClasses = new Set(SCALE_INTERVALS.minor.map((i) => (5 + i) % 12)); // F minor
    const chords = chordProgressionNotes('F', 'minor', 'dub_m9', 3);
    expect(chords).toHaveLength(4);
    for (const chord of chords) {
      expect(chord).toHaveLength(5);
      for (const note of chord) expect(pitchClasses.has(noteNameToMidi(note) % 12)).toBe(true);
    }
  });
});
