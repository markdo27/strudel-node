import { describe, expect, it } from 'vitest';
import { gunzipSync } from 'fflate';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';
import { buildAbletonLive12Als, sanitizeFileSlug } from '../../src/export/als-writer';
import { masterToLufs, measureLufs, truePeak } from '../../src/export/master-lufs';
import { encodeStereoWav16 } from '../../src/export/wav-encoder';
import { writeMidiFile } from '../../src/export/midi-writer';
import { planExportStems, exportAbletonProjectZip } from '../../src/export/ableton-export';
import { stemTopology } from '../../src/export/stem-plan';
import { analyzeTopology } from '../../src/model/topology';
import type { FxNode, PatchDocument } from '../../src/model/schema';

describe('Ableton export formats', () => {
  it('keeps silence finite, reaches gated LUFS on a sine, and contains intersample peaks', () => {
    const zero = new Float32Array(44100);
    expect(masterToLufs([zero, zero], 44100)[0].every(v => v === 0)).toBe(true);
    const tone = Float32Array.from({ length: 88200 }, (_, i) => 0.04 * Math.sin(2 * Math.PI * 1000 * i / 44100));
    const [l, r] = masterToLufs([tone, tone], 44100);
    expect(measureLufs(l, r, 44100)).toBeCloseTo(-14, 1);
    expect(truePeak(l, r)).toBeLessThanOrEqual(10 ** (-1 / 20) + 1e-6);
    const hot = Float32Array.from(tone, v => v * 100);
    const limited = masterToLufs([hot, hot], 44100);
    expect(truePeak(...limited)).toBeLessThanOrEqual(10 ** (-1 / 20) + 1e-6);
  });

  it('writes finite stereo PCM and rejects mismatched lengths', () => {
    const wav = encodeStereoWav16(new Float32Array([NaN, 2, -2]), new Float32Array(3), 44100);
    expect(Buffer.from(wav.subarray(0, 4)).toString()).toBe('RIFF');
    const view = new DataView(wav.buffer);
    expect(view.getUint32(40, true)).toBe(12);
    expect(view.getInt16(44, true)).toBe(0);
    expect(view.getInt16(48, true)).toBe(32767);
    expect(() => encodeStereoWav16(new Float32Array(2), new Float32Array(3), 44100)).toThrow();
  });

  it('writes type-1 MIDI with 480 PPQ, tempo, UTF-8 names and markers, channel-10 drums', () => {
    const midi = writeMidiFile({ bpm: 134, markers: [{ beat: 0, name: 'INTRO' }], tracks: [
      { name: 'Kick', channel: 9, notes: [{ pitch: 36, startBeat: 0, durationBeats: 0.25, velocity: 110 }] },
    ] });
    const data = Buffer.from(midi);
    expect(data.subarray(0, 4).toString()).toBe('MThd');
    expect(data.readUInt16BE(8)).toBe(1);
    expect(data.readUInt16BE(12)).toBe(480);
    expect(data.includes(Buffer.from('INTRO'))).toBe(true);
    expect(data.includes(Buffer.from([0x99, 36, 110]))).toBe(true);
    expect(data.includes(Buffer.from([0x78, 0x89, 36, 0]))).toBe(true);
  });

  it('builds Live 12 XML with relative samples, exact frames and unique global ids', async () => {
    const als = await buildAbletonLive12Als({ trackName: 'Đêm & <Techno> "909"', bpm: 134, sampleRate: 44100,
      totalBeats: 16, locators: [{ beat: 0, name: 'INTRO & 1' }], stems: [
        { trackName: 'Kick & Sub', relativePath: 'Samples/Kick.wav', fileSize: 10044, frames: 2500 },
        { trackName: 'Master Mix', relativePath: 'Samples/Master.wav', fileSize: 10044, frames: 2500, muted: true },
      ] });
    const xml = new TextDecoder().decode(gunzipSync(als));
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n')).toBe(true);
    expect(xml).toContain('MinorVersion="12.0_12049"');
    expect(xml).toContain('<Manual Value="134" />');
    expect(xml).toContain('INTRO &amp; 1');
    expect(xml).toContain('DefaultDuration Value="2500"');
    expect(xml).toContain('Samples/Kick.wav');
    expect(xml).not.toMatch(/(?:[A-Z]:\\|\/Users\/|\.\.\/)/);
    const ids = Array.from(xml.matchAll(/<(?:[\w.]*Target|Pointee|ControllerTargets\.[\w.]+)\b[^>]*\bId="(\d+)"/g), m => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(sanitizeFileSlug('Đêm & <Techno> "909"')).toMatch(/^[A-Za-z0-9_-]+$/);
  });
});

describe('export planning and cancellation', () => {
  it('has no stems on empty canvas, respects mute/solo, and assigns every output once', () => {
    const empty = STARTER_RIGS.find(r => r.id === 'empty-guided')!.build();
    expect(planExportStems(empty)).toEqual([]);
    const rig = STARTER_RIGS.find(r => r.id === 'berlin-warehouse')!.build();
    const stems = planExportStems(rig);
    expect(stems.length).toBeGreaterThan(0);
    const edges = stems.flatMap(s => s.outputEdgeIds);
    expect(new Set(edges).size).toBe(edges.length);
    const muted = { ...rig, nodes: rig.nodes.map(n => n.kind === 'sound' ? { ...n, muted: true } : n) };
    expect(planExportStems(muted).every(s => s.soundNodeIds.length === 0)).toBe(true);
  });

  it('aborts before loading or touching WebAudio', async () => {
    const signal = AbortSignal.abort();
    const empty = STARTER_RIGS.find(r => r.id === 'empty-guided')!.build();
    await expect(exportAbletonProjectZip(empty, { bakeSidechain: true, includeMasterMix: true, signal })).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('keeps shared fan-in FX once and preserves original AUTO SEND flags when partitioned', () => {
    const rig = STARTER_RIGS.find(r => r.id === 'berlin-warehouse')!.build();
    const kick = rig.nodes.find(n => n.kind === 'sound' && n.soundType === 'kick')!;
    const acid = rig.nodes.find(n => n.kind === 'sound' && n.soundType === 'acid303')!;
    const delay = rig.nodes.find((n): n is FxNode => n.kind === 'fx' && n.fxType === 'tapeDelay')!;
    const doc: PatchDocument = { ...rig, edges: [
      { id: 'dry', source: kick.id, target: 'main' },
      { id: 'send-kick', source: kick.id, target: delay.id },
      { id: 'send-acid', source: acid.id, target: delay.id },
      { id: 'return', source: delay.id, target: 'main' },
    ] };
    const plans = planExportStems(doc), shared = plans.filter(p => p.kind === 'fx');
    expect(shared).toHaveLength(1);
    expect(shared[0].soundNodeIds.sort()).toEqual([acid.id, kick.id].sort());
    expect(shared[0].outputEdgeIds).toEqual(['return']);
    const topology = stemTopology(doc, analyzeTopology(doc), shared[0]);
    const kickPath = topology.pathsByStage.main.find(p => p.soundNodeId === kick.id)!;
    expect(kickPath.autoSendFxIds.has(delay.id)).toBe(true);
    expect(plans.flatMap(p => p.outputEdgeIds).sort()).toEqual(['dry', 'return']);
  });

  it('renders one standalone Noise Lift stem even when routed to several stages', () => {
    const rig = STARTER_RIGS.find(r => r.id === 'berlin-warehouse')!.build();
    const riser = rig.nodes.find((n): n is FxNode => n.kind === 'fx' && n.fxType === 'filterRiser')!;
    const doc: PatchDocument = { ...rig, nodes: rig.nodes.map(n => n.id === riser.id && n.kind === 'fx' && n.fxType === 'filterRiser' ? { ...n, params: { ...n.params, noiseLift: 0.7 } } : n),
      edges: [{ id: 'build-noise', source: riser.id, target: 'build' }, { id: 'main-noise', source: riser.id, target: 'main' }],
    };
    const plans = planExportStems(doc);
    expect(plans).toHaveLength(1);
    expect(plans[0].kind).toBe('fx');
    expect(plans[0].soundNodeIds).toEqual([]);
    expect(plans[0].outputEdgeIds).toHaveLength(2);
  });
});
