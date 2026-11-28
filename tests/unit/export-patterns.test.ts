import { beforeAll, describe, expect, it } from 'vitest';
import * as core from '@strudel/core';
import * as mini from '@strudel/mini';
import * as tonal from '@strudel/tonal';
import * as transpiler from '@strudel/transpiler';
import type { StrudelBundle } from '../../src/audio/audio-boot';
import { collectExportPatterns } from '../../src/export/pattern-events';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';
import { arrangementTiming } from '../../src/export/stem-plan';

const bundle = { core, mini, tonal, transpiler } as StrudelBundle;
beforeAll(async () => { await core.evalScope(core, mini, tonal); });

describe('MIDI derived from the real Strudel schedule', () => {
  it('exports actual pitched haps, stage resets and one MIDI kick per main hit', async () => {
    const doc = STARTER_RIGS.find(r => r.id === 'berlin-warehouse')!.build();
    const { totalBars } = arrangementTiming(doc);
    const result = await collectExportPatterns(bundle, doc, totalBars);
    expect(result.events.length).toBeGreaterThan(100);
    const kick = result.midiTracks.find(t => t.name === 'Warehouse 909 Kick') ?? result.midiTracks.find(t => t.channel === 9 && t.notes.some(n => n.pitch === 36));
    expect(kick).toBeDefined();
    expect(kick!.notes.every(n => n.pitch === 36)).toBe(true);
    // Intro begins with four on-grid kick hits, despite sub + rumble timbre layers.
    expect(kick!.notes.filter(n => n.startBeat < 4).map(n => n.startBeat)).toEqual([0, 1, 2, 3]);
    // Sidechain triggers only on the 4 main kick beats in bar 0, never on the 12 internal rumble 16ths.
    const bar0Seconds = 240 / doc.meta.bpm;
    const bar0Sidechain = result.kickOnsets.filter(sec => sec < bar0Seconds - 1e-4);
    expect(bar0Sidechain).toHaveLength(4);
    expect(result.midiTracks.some(t => t.channel === undefined && t.notes.some(n => n.pitch < 60))).toBe(true);
    expect(result.events.every(e => e.cycle >= 0 && e.cycle < totalBars)).toBe(true);
  });

  it('obeys the kick trigger toggle and does not write muted/solo-excluded tracks', async () => {
    const doc = STARTER_RIGS.find(r => r.id === 'berlin-warehouse')!.build();
    doc.nodes = doc.nodes.map(n => n.kind === 'sound' && n.soundType === 'kick' ? { ...n, params: { ...n.params, sidechainTrigger: false }, solo: true } : n);
    const result = await collectExportPatterns(bundle, doc, arrangementTiming(doc).totalBars);
    expect(result.kickOnsets).toEqual([]);
    expect(result.midiTracks).toHaveLength(1);
    expect(result.midiTracks[0].notes.every(n => n.pitch === 36)).toBe(true);
  });
});
