import { beforeAll, describe, expect, it } from 'vitest';
import * as strudelCore from '@strudel/core';
import * as strudelMini from '@strudel/mini';
import * as strudelTonal from '@strudel/tonal';
import { transpiler } from '@strudel/transpiler';
import type { PatchDocument, SnareSoundNode, SoundNode } from '../../src/model/schema';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';
import { compileSoundVoice } from '../../src/compiler/voice-builders';
import { compileStageForLive, compileTrackForExport } from '../../src/compiler/strudel-compiler';
import {
  HAT_HUMANIZE_DEPTH,
  barRowsMini,
  fillPeriodBars,
  hash01,
  humanizeFactor,
} from '../../src/compiler/groove';

type Hap = ReturnType<strudelCore.Pattern['queryArc']>[number];

async function evalCode(code: string): Promise<strudelCore.Pattern> {
  const { pattern } = await strudelCore.evaluate(code, transpiler);
  expect(strudelCore.isPattern(pattern)).toBe(true);
  return pattern as strudelCore.Pattern;
}

function getRig(id: string): PatchDocument {
  const rig = STARTER_RIGS.find((r) => r.id === id);
  if (!rig) throw new Error(`Missing rig ${id}`);
  return rig.build();
}

function soundById(doc: PatchDocument, id: string): SoundNode {
  const node = doc.nodes.find((n): n is SoundNode => n.kind === 'sound' && n.id === id);
  if (!node) throw new Error(`Missing sound ${id}`);
  return node;
}

function onsets(pattern: strudelCore.Pattern, from: number, to: number, nodeId?: string): Hap[] {
  return pattern
    .queryArc(from, to)
    .filter((h) => h.hasOnset() && (nodeId === undefined || h.value?._nodeId === nodeId));
}

/** A comparable fingerprint of each hit: time, sample, sample index, level, pan, filter. */
function fingerprint(haps: readonly Hap[]): string[] {
  const num = (v: unknown) => (typeof v === 'number' ? v.toFixed(5) : String(v ?? ''));
  return haps
    .map((h) =>
      [
        Number(h.whole!.begin).toFixed(5),
        h.value.s,
        num(h.value.n),
        num(h.value.note),
        num(h.value.gain),
        num(h.value.velocity),
        num(h.value.pan),
        num(h.value.cutoff ?? h.value.lpf),
        num(h.value.decay),
      ].join('|'),
    )
    .sort();
}

const MAIN_START_CYCLE = 24; // intro 16 + build 8 bars
const MAIN_BARS = 16;
const MAIN_2_START_CYCLE = 64; // + main 16, break 16, build 2 8 bars

beforeAll(async () => {
  await strudelCore.evalScope(strudelCore, strudelMini, strudelTonal, {
    setcps: () => strudelCore.silence,
    setCps: () => strudelCore.silence,
  });
});

describe('groove: deterministic humanize, ghosts and fills', () => {
  it('hashes and humanizes deterministically within +/-12%', () => {
    expect(hash01('hat-main', 3, 5)).toBe(hash01('hat-main', 3, 5));
    expect(hash01('hat-main', 3, 5)).not.toBe(hash01('hat-main', 3, 6));
    for (let bar = 0; bar < 8; bar += 1) {
      for (let step = 0; step < 16; step += 1) {
        const f = humanizeFactor('hat-main', bar, step);
        expect(f).toBeGreaterThanOrEqual(1 - HAT_HUMANIZE_DEPTH);
        expect(f).toBeLessThanOrEqual(1 + HAT_HUMANIZE_DEPTH);
      }
    }
  });

  it('compiles the same code every time (no random() at play time)', () => {
    const doc = getRig('berlin-warehouse');
    for (const id of ['kick-main', 'hat-main', 'acid-main', 'pad-main', 'stab-main']) {
      const node = soundById(doc, id);
      const a = compileSoundVoice(node, doc.meta, { stageBars: 16, stageKind: 'main' });
      const b = compileSoundVoice(node, doc.meta, { stageBars: 16, stageKind: 'main' });
      expect(a).toBe(b);
      expect(a).not.toMatch(/\b(rand|perlin|degrade|sometimes)\b/);
    }
  });

  it('plays identical drum, acid and stab hits live and in the export over all of MAIN and MAIN 2', async () => {
    const doc = getRig('berlin-warehouse');
    const parts = [
      { stageId: 'main', start: MAIN_START_CYCLE, ids: ['hat-main', 'kick-main', 'acid-main', 'bass-main'] },
      { stageId: 'main-2', start: MAIN_2_START_CYCLE, ids: ['hat-main', 'kick-main', 'acid-main', 'stab-main'] },
    ];
    for (const part of parts) {
      const live = await evalCode(compileStageForLive(doc, part.stageId, part.start).code);
      const end = part.start + MAIN_BARS;
      for (const id of part.ids) {
        const exported = await evalCode(compileTrackForExport(doc, id).code);
        const liveHits = fingerprint(onsets(live, part.start, end, id));
        const exportHits = fingerprint(onsets(exported, part.start, end, id));
        expect(liveHits.length).toBeGreaterThan(0);
        expect(exportHits).toEqual(liveHits);
      }
    }
  });

  it('varies hat levels from hit to hit and bar to bar', async () => {
    const doc = getRig('berlin-warehouse');
    const pattern = await evalCode(compileStageForLive(doc, 'main').code);
    const bar0 = onsets(pattern, 0, 1, 'hat-main').map((h) => Number(h.value.gain));
    const bar1 = onsets(pattern, 1, 2, 'hat-main').map((h) => Number(h.value.gain));
    expect(new Set(bar0.map((g) => g.toFixed(3))).size).toBeGreaterThan(3);
    expect(bar0).not.toEqual(bar1);
  });

  it('adds quiet ghost hats on empty 16ths before the beat', async () => {
    const doc = getRig('berlin-warehouse');
    const hat = soundById(doc, 'hat-main');
    expect(hat.soundType === 'hihat' && hat.params.steps[3]).toBe(0);
    const pattern = await evalCode(compileSoundVoice(hat, { ...doc.meta, swing: 0 }, { stageBars: 16 }));
    const ghost = onsets(pattern, 0, 1).find((h) => Math.abs(Number(h.whole!.begin) - 3 / 16) < 1e-6);
    expect(ghost).toBeDefined();
    expect(Number(ghost!.value.gain)).toBeLessThan(0.4);
  });

  it('closes every 8-bar phrase with an open hat and a kick drop', async () => {
    const doc = getRig('berlin-warehouse');
    expect(fillPeriodBars(16)).toBe(8);
    const pattern = await evalCode(compileStageForLive(doc, 'main').code);
    for (const fillBar of [7, 15]) {
      const openHat = onsets(pattern, fillBar, fillBar + 1, 'hat-main').filter((h) => h.value.s === 't909_oh');
      expect(openHat.some((h) => Math.abs(Number(h.whole!.begin) - (fillBar + 14 / 16)) < 1e-6)).toBe(true);
    }
    const kickSamples = (bar: number) =>
      onsets(pattern, bar, bar + 1, 'kick-main').filter((h) => h.value.s === 't909_bd').length;
    expect(kickSamples(0)).toBe(4);
    expect(kickSamples(6)).toBe(4);
    expect(kickSamples(7)).toBe(3);
  });

  it('flams the snare into the last beat of the phrase', async () => {
    const doc = getRig('acid-peak');
    const clap = soundById(doc, 'clap-acid') as SnareSoundNode;
    const pattern = await evalCode(compileSoundVoice(clap, { ...doc.meta, swing: 0 }, { stageBars: 8 }));
    const times = (bar: number) => onsets(pattern, bar, bar + 1).map((h) => Number(h.whole!.begin) - bar);
    const plain = times(0);
    const fill = times(7);
    expect(plain.some((t) => Math.abs(t - 13.75 / 16) < 1e-6)).toBe(false);
    expect(fill.some((t) => Math.abs(t - 13.75 / 16) < 1e-6)).toBe(true);
    expect(fill.some((t) => Math.abs(t - 14 / 16) < 1e-6)).toBe(true);
    expect(fill.length).toBeGreaterThan(plain.length);
  });

  it('swings off-beat 16ths by the swing amount times one 16th', async () => {
    const doc = getRig('berlin-warehouse');
    const hat = soundById(doc, 'hat-main');
    const pattern = await evalCode(compileSoundVoice(hat, { ...doc.meta, swing: 0.2 }, { stageBars: 16 }));
    const begins = onsets(pattern, 0, 1).map((h) => Number(h.whole!.begin));
    expect(begins.some((t) => Math.abs(t - (1 + 0.2) / 16) < 1e-6)).toBe(true);
    expect(begins.some((t) => Math.abs(t - 2 / 16) < 1e-6)).toBe(true);
  });

  it('folds repeated bar rows and evaluates them one row per bar', async () => {
    const mini = barRowsMini([
      ['1', '~'],
      ['1', '~'],
      ['~', '1'],
    ]);
    expect(mini).toBe('<[1 ~]!2 [~ 1]>');
    expect(barRowsMini([['1', '~'], ['1', '~']])).toBe('1 ~');
    const pattern = await evalCode(`s("bd").struct("${mini}")`);
    const begins = onsets(pattern, 0, 3).map((h) => Number(h.whole!.begin));
    expect(begins).toEqual([0, 1, 2.5]);
  });
});

describe('evolution: MAIN phrasing', () => {
  const notesOfBar = (haps: readonly Hap[], bar: number): string[] =>
    haps
      .filter((h) => Math.floor(Number(h.whole!.begin)) === bar)
      .sort((x, y) => Number(x.whole!.begin) - Number(y.whole!.begin))
      .map((h) => String(h.value.note));

  it('turns the 303 and the sub bar to bar in MAIN, on the same grid with the same notes', async () => {
    const doc = getRig('berlin-warehouse');
    const meta = { ...doc.meta, swing: 0 };
    for (const id of ['acid-main', 'bass-main']) {
      const node = soundById(doc, id);
      const main = onsets(await evalCode(compileSoundVoice(node, meta, { stageBars: 16, stageKind: 'main' })), 0, 4);
      const build = onsets(await evalCode(compileSoundVoice(node, meta, { stageBars: 8, stageKind: 'build' })), 0, 2);
      expect(notesOfBar(main, 0), id).not.toEqual(notesOfBar(main, 1));
      expect([...notesOfBar(main, 1)].sort()).toEqual([...notesOfBar(main, 0)].sort());
      expect(main.every((h) => Math.abs(Number(h.whole!.begin) * 16 - Math.round(Number(h.whole!.begin) * 16)) < 1e-6)).toBe(true);
      // Outside MAIN the line repeats as written.
      expect(notesOfBar(build, 1)).toEqual(notesOfBar(build, 0));
    }
    const acid = soundById(doc, 'acid-main');
    const acidMain = onsets(await evalCode(compileSoundVoice(acid, meta, { stageBars: 16, stageKind: 'main' })), 0, 4);
    expect(notesOfBar(acidMain, 2)).toEqual(notesOfBar(acidMain, 0));
  });

  it('detunes the metal clang slowly, within 2.5%, and leaves other snares fixed', async () => {
    const doc = getRig('industrial-90s');
    const metal = soundById(doc, 'metal-ind');
    const haps = onsets(await evalCode(compileSoundVoice(metal, doc.meta, { stageBars: 16, stageKind: 'main' })), 0, 16);
    const speeds = haps.map((h) => Number(h.value.speed));
    const lo = Math.min(...speeds);
    const hi = Math.max(...speeds);
    expect(hi / lo).toBeGreaterThan(1.02);
    expect(hi / lo).toBeLessThan(1.052);
    const rim = soundById(doc, 'rim-ind');
    expect(compileSoundVoice(rim, doc.meta, { stageBars: 16, stageKind: 'main' })).toMatch(/\.speed\([\d.]+\)/);
  });
});
