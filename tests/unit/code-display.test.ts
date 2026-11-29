import { beforeAll, describe, expect, it } from 'vitest';
import * as strudelCore from '@strudel/core';
import * as strudelMini from '@strudel/mini';
import * as strudelTonal from '@strudel/tonal';
import { transpiler } from '@strudel/transpiler';
import { compileFullSongPatternCode, compileStageForLive } from '../../src/compiler/strudel-compiler';
import { MAX_LINE, formatChain } from '../../src/compiler/pretty';
import { partHeader, voiceComment } from '../../src/compiler/voice-labels';
import { overrideExpression } from '../../src/audio/code-override';
import type { PatchDocument, SoundNode, StageNode } from '../../src/model/schema';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';

interface HapLike {
  whole?: { begin: { valueOf(): number }; end: { valueOf(): number } };
  part: { begin: { valueOf(): number }; end: { valueOf(): number } };
  value: unknown;
}

beforeAll(async () => {
  await strudelCore.evalScope(strudelCore, strudelMini, strudelTonal, {
    setcps: () => strudelCore.silence,
    setCps: () => strudelCore.silence,
  });
});

async function patternOf(code: string): Promise<strudelCore.Pattern> {
  const { pattern } = await strudelCore.evaluate(code, transpiler);
  expect(strudelCore.isPattern(pattern)).toBe(true);
  return pattern as strudelCore.Pattern;
}

/** Everything audible about a hap, minus the meter tag the readable code leaves out. */
function hapKey(hap: HapLike): string {
  const value = { ...(hap.value as Record<string, unknown>) };
  delete value._nodeId;
  const sorted = Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
  const span = (s: HapLike['part'] | undefined) => (s ? `${Number(s.begin.valueOf())}-${Number(s.end.valueOf())}` : 'none');
  return `${span(hap.whole)}|${span(hap.part)}|${JSON.stringify(sorted)}`;
}

async function hapsOf(code: string, cycles: number): Promise<string[]> {
  const pattern = await patternOf(code);
  return (pattern.queryArc(0, cycles) as HapLike[]).map(hapKey).sort();
}

function stagesOf(doc: PatchDocument): StageNode[] {
  return doc.stageOrder
    .map((id) => doc.nodes.find((n): n is StageNode => n.kind === 'stage' && n.id === id))
    .filter((n): n is StageNode => n !== undefined);
}

const songBars = (doc: PatchDocument) => stagesOf(doc).reduce((sum, stage) => sum + stage.bars, 0);

describe('readable CODE panel code', () => {
  for (const rig of STARTER_RIGS) {
    it(`${rig.id}: every part plays the same notes as the engine code`, async () => {
      const doc = rig.build();
      for (const stage of stagesOf(doc)) {
        const run = compileStageForLive(doc, stage.id, 0);
        const shown = compileStageForLive(doc, stage.id, 0, { display: true });
        expect(shown.activeSoundIds).toEqual(run.activeSoundIds);
        if (run.isSilent) {
          expect(shown.code).toBe('silence');
          continue;
        }
        expect(shown.code).not.toContain('_nodeId');
        expect(shown.code.match(/^ *\/\/ /gmu)?.length).toBe(run.activeSoundIds.length);
        const [compact, readable] = await Promise.all([hapsOf(run.code, stage.bars), hapsOf(shown.code, stage.bars)]);
        expect(readable.length).toBeGreaterThan(0);
        expect(readable).toEqual(compact);
      }
    });

    it(`${rig.id}: the full song plays the same notes as the export code`, async () => {
      const doc = rig.build();
      const bars = songBars(doc);
      const [compact, readable] = await Promise.all([
        hapsOf(compileFullSongPatternCode(doc), bars),
        hapsOf(compileFullSongPatternCode(doc, { display: true }), bars),
      ]);
      expect(readable).toEqual(compact);
    });
  }

  it('custom code made from the readable code still plays (comments inside the override)', async () => {
    const doc = STARTER_RIGS[0].build();
    const stage = stagesOf(doc)[0];
    const shown = compileStageForLive(doc, stage.id, 0, { display: true }).code;
    const run = compileStageForLive(doc, stage.id, 4).code;
    const [fromOverride, fromEngine] = await Promise.all([
      hapsOf(overrideExpression(shown, 4), stage.bars + 4),
      hapsOf(run, stage.bars + 4),
    ]);
    expect(fromOverride).toEqual(fromEngine);
  });

  it('labels every part with its number and bars in the full song', () => {
    const doc = STARTER_RIGS[0].build();
    const song = compileFullSongPatternCode(doc, { display: true });
    let start = 1;
    stagesOf(doc).forEach((stage, index) => {
      expect(song).toContain(partHeader(index + 1, stage.label, stage.bars, start));
      start += stage.bars;
    });
    expect(compileFullSongPatternCode(doc)).toContain(`// ${stagesOf(doc)[0].label} (${stagesOf(doc)[0].bars} bars)`);
  });

  it('keeps short chains on one line and puts each call of a long chain on its own line', () => {
    expect(formatChain('s("t909_bd*4").gain(0.9).orbit(1)')).toBe('s("t909_bd*4").gain(0.9).orbit(1)');
    const long = 'note("c2 ~ eb2 ~ g2 ~ c3 ~").s(\'sawtooth\').lpf(sine.range(300, 900).slow(16)).gain(0.8).orbit(3)';
    const lines = formatChain(long).split('\n');
    expect(lines[0]).toBe('note("c2 ~ eb2 ~ g2 ~ c3 ~")');
    expect(lines.slice(1)).toEqual(["  .s('sawtooth')", '  .lpf(sine.range(300, 900).slow(16))', '  .gain(0.8)', '  .orbit(3)']);
  });

  it('never splits inside strings, even ones with dots and parentheses', () => {
    const tricky = `s("a.b(c) x.y").pan("0.25 .5").gain("<0.5 0.75>").lpf(1200).hpf(150).room(0.2).orbit(2)`;
    const formatted = formatChain(tricky);
    expect(formatted.split('\n')[0]).toBe('s("a.b(c) x.y")');
    expect(formatted.replace(/\s+/gu, '')).toBe(tricky.replace(/\s+/gu, ''));
    expect(formatted.split('\n').every((line) => line.length <= MAX_LINE)).toBe(true);
  });

  it('spreads a nested stack voice by voice', () => {
    const nested = `stack(\n  note("c1").s('sine').decay(0.2).clip(0.8).gain(0.7).lpf(400).hpf(30).room(0.1),\n  note("c1").s('sawtooth').lpf(400)\n).transpose("<0 3>").orbit(4)`;
    expect(formatChain(nested).split('\n')).toEqual([
      'stack(',
      '  note("c1")',
      "    .s('sine')",
      '    .decay(0.2)',
      '    .clip(0.8)',
      '    .gain(0.7)',
      '    .lpf(400)',
      '    .hpf(30)',
      '    .room(0.1),',
      "  note(\"c1\").s('sawtooth').lpf(400)",
      ')',
      '  .transpose("<0 3>")',
      '  .orbit(4)',
    ]);
  });

  it('writes the sound name and what it plays, on one line', () => {
    const base = STARTER_RIGS[0].build().nodes.find((n): n is SoundNode => n.kind === 'sound' && n.soundType === 'kick');
    if (!base) throw new Error('no kick');
    expect(voiceComment({ ...base, label: 'Warehouse Kick' })).toBe('// Warehouse Kick (kick)');
    expect(voiceComment({ ...base, label: 'Kick' })).toBe('// Kick');
    expect(voiceComment({ ...base, label: 'Two\nLines' })).toBe('// Two Lines (kick)');
  });
});
