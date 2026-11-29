import { beforeAll, describe, expect, it } from 'vitest';
import * as strudelCore from '@strudel/core';
import * as strudelMini from '@strudel/mini';
import * as strudelTonal from '@strudel/tonal';
import { transpiler } from '@strudel/transpiler';
import {
  type Acid303SoundNode,
  type DarkPadSoundNode,
  type HiHatSoundNode,
  type KickSoundNode,
  type PatchDocument,
  type SnareSoundNode,
  type SubBassSoundNode,
} from '../../src/model/schema';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';
import { compileSoundVoice } from '../../src/compiler/voice-builders';
import {
  compileFullSongPatternCode,
  compileStageForLive,
  compileTrackForExport,
  getAudibleSoundIds,
} from '../../src/compiler/strudel-compiler';

async function evalStrudelCode(code: string): Promise<strudelCore.Pattern> {
  const { pattern } = await strudelCore.evaluate(code, transpiler);
  expect(strudelCore.isPattern(pattern)).toBe(true);
  return pattern as strudelCore.Pattern;
}

function getRig(id: string): PatchDocument {
  const rig = STARTER_RIGS.find((r) => r.id === id);
  if (!rig) throw new Error(`Missing rig ${id}`);
  return rig.build();
}

beforeAll(async () => {
  await strudelCore.evalScope(strudelCore, strudelMini, strudelTonal, {
    setcps: () => strudelCore.silence,
    setCps: () => strudelCore.silence,
  });
});

describe('voice-builders & strudel-compiler', () => {
  it('maps the Dark Pad Space knob into audible room controls for live and export voices', async () => {
    const doc = getRig('berlin-warehouse');
    const pad = doc.nodes.find((node): node is DarkPadSoundNode => node.kind === 'sound' && node.soundType === 'darkPad')!;
    const dry = { ...pad, params: { ...pad.params, space: 0 } };
    const roomy = { ...pad, params: { ...pad.params, space: 1 } };
    const dryCode = compileSoundVoice(dry, doc.meta, { stageBars: 8 });
    const roomyCode = compileSoundVoice(roomy, doc.meta, { stageBars: 8 });
    expect(roomyCode).not.toBe(dryCode);
    const dryPattern = await evalStrudelCode(dryCode);
    const roomyPattern = await evalStrudelCode(roomyCode);
    const dryHaps = dryPattern.queryArc(0, 1).filter((hap) => hap.hasOnset());
    const roomyHaps = roomyPattern.queryArc(0, 1).filter((hap) => hap.hasOnset());
    expect(roomyHaps).toHaveLength(dryHaps.length);
    expect(dryHaps.every((hap) => !hap.value.room)).toBe(true);
    expect(roomyHaps.every((hap) => Number(hap.value.room) > 0)).toBe(true);
    const roomyNodes = doc.nodes.map((node) => (node.id === pad.id ? roomy : node));
    // Through the Hall Space FX the pad gets its space there, so it skips its own room
    // (no reverb on reverb). Wired straight to a Stage, the knob drives Strudel's room.
    const viaHall = compileTrackForExport({ ...doc, nodes: roomyNodes }, pad.id);
    expect(viaHall.code).not.toContain('.room(');
    const direct = compileTrackForExport(
      {
        ...doc,
        nodes: roomyNodes,
        edges: [
          ...doc.edges.filter((e) => e.source !== pad.id),
          { id: 'e-pad-direct', source: pad.id, target: 'break' },
        ],
      },
      pad.id,
    );
    expect(direct.code).toContain('.room(');
  });
  it('compiles berlin-warehouse MAIN stage with fixed orbits, t909_bd, rumble suppression, and real Strudel haps', async () => {
    const doc = getRig('berlin-warehouse');
    const plan = compileStageForLive(doc, 'main');

    expect(plan.stageId).toBe('main');
    expect(plan.bars).toBe(16);
    expect(plan.isSilent).toBe(false);
    expect(plan.activeSoundIds).toEqual(['kick-main', 'hat-main', 'acid-main', 'pad-main', 'bass-main', 'perc-main']);
    expect(plan.code).toContain('t909_bd');
    expect(plan.code).toContain('.orbit(1)');
    expect(plan.code).toContain('.orbit(2)');
    expect(plan.code).toContain('.orbit(3)');
    expect(plan.code).toContain('.orbit(4)');
    expect(plan.code).toContain('.orbit(5)');
    expect(plan.code).toContain('.orbit(8)');
    expect(plan.code).not.toContain('.late(');
    expect(plan.code).not.toContain('\u2014');

    // External fx-rumble is non-bypassed on kick-main -> fx-rumble -> main,
    // so kick internal rumble should be suppressed compared to when fx-rumble is bypassed.
    const bypassedDoc: PatchDocument = {
      ...doc,
      nodes: doc.nodes.map((n) =>
        n.id === 'fx-rumble' && n.kind === 'fx' ? { ...n, bypassed: true } : n,
      ),
    };
    const bypassedPlan = compileStageForLive(bypassedDoc, 'main');
    expect(bypassedPlan.code.length).toBeGreaterThan(plan.code.length);

    const pat = await evalStrudelCode(plan.code);
    const onsets = pat.queryArc(0, 1).filter((h) => h.hasOnset());
    expect(onsets.length).toBeGreaterThan(8);

    const nodeIds = new Set(onsets.map((h) => h.value?._nodeId));
    expect(nodeIds).toEqual(new Set(['kick-main', 'hat-main', 'acid-main', 'pad-main', 'bass-main', 'perc-main']));

    const kickHaps = onsets.filter((h) => h.value?._nodeId === 'kick-main');
    expect(kickHaps.length).toBe(8); // 4 sample hits + 4 sbd hits, no internal rumble
    for (const h of kickHaps) {
      expect(h.value.orbit).toBe(1);
    }

    const bypassedPat = await evalStrudelCode(bypassedPlan.code);
    const bypassedKickHaps = bypassedPat
      .queryArc(0, 1)
      .filter((h) => h.hasOnset() && h.value?._nodeId === 'kick-main');
    expect(bypassedKickHaps.length).toBeGreaterThan(kickHaps.length);
  });

  it('compiles all 6 Sound Node types cleanly and evaluates every one to valid Strudel haps', async () => {
    const baseMeta = getRig('berlin-warehouse').meta;

    const kick: KickSoundNode = {
      id: 'k1',
      kind: 'sound',
      soundType: 'kick',
      role: 'pulse',
      label: 'Kick',
      presetId: 'kick-warehouse-909',
      orbitId: 1,
      position: { x: 0, y: 0 },
      expanded: false,
      muted: false,
      solo: false,
      params: {
        sampleBank: 'tind_bd',
        sampleIndex: 1,
        punch: 0.8,
        rumble: 0.5,
        drive: 0.4,
        subBlend: 0.6,
        subDecay: 0.45,
        pitchPunch: 0.6,
        rumbleTone: 0.35,
        sidechainTrigger: true,
        steps: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
      },
    };
    const kickCode = compileSoundVoice(kick, baseMeta, {
      stageBars: 16,
      suppressInternalRumble: false,
    });
    expect(kickCode).toContain('tind_bd');
    expect(kickCode).toContain('sbd');
    expect(kickCode).toContain('.orbit(1)');
    const kickPat = await evalStrudelCode(kickCode);
    const kickOnsets = kickPat.queryArc(0, 1).filter((h) => h.hasOnset());
    expect(kickOnsets.length).toBeGreaterThan(8);
    expect(kickOnsets.every((h) => h.value._nodeId === 'k1' && h.value.orbit === 1)).toBe(true);

    const hatEuclidean: HiHatSoundNode = {
      id: 'h1',
      kind: 'sound',
      soundType: 'hihat',
      role: 'top',
      label: 'Hat',
      presetId: 'hat-euclidean-minimal',
      orbitId: 2,
      position: { x: 0, y: 0 },
      expanded: false,
      muted: false,
      solo: false,
      params: {
        closedIndex: 2,
        openIndex: 1,
        openness: 0.5,
        movement: 0.6,
        brightness: 0.6,
        closedOpenBlend: 0.4,
        euclideanEnabled: true,
        euclideanHits: 7,
        euclideanSteps: 16,
        euclideanRotate: 2,
        stereoDrift: 0.4,
        hpTrim: 0.4,
        steps: [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0],
      },
    };
    const hatCode = compileSoundVoice(hatEuclidean, baseMeta, { stageBars: 8 });
    expect(hatCode).toContain('x(7,16,2)');
    expect(hatCode).toContain('.orbit(2)');
    expect(hatCode).toContain('.swingBy(');
    const hatPat = await evalStrudelCode(hatCode);
    expect(hatPat.queryArc(0, 1).filter((h) => h.hasOnset()).length).toBeGreaterThanOrEqual(7);

    const snare: SnareSoundNode = {
      id: 's1',
      kind: 'sound',
      soundType: 'snare',
      role: 'perc',
      label: 'Snare',
      presetId: 'snare-build-roll',
      orbitId: 3,
      position: { x: 0, y: 0 },
      expanded: false,
      muted: false,
      solo: false,
      params: {
        soundKind: 'indSnare',
        sampleIndex: 1,
        snap: 0.8,
        space: 0.35,
        fill: 0.6,
        bpTone: 0.6,
        pitch: 0.55,
        autoBuildRoll: true,
        steps: [0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0],
      },
    };
    const snareCode = compileSoundVoice(snare, baseMeta, { stageBars: 8 });
    expect(snareCode).toContain('tind_sd');
    expect(snareCode).toContain('.orbit(3)');
    const snarePat = await evalStrudelCode(snareCode);
    // Bar 0 = base (2 hits), Bar 6 = roll2 (8 hits), Bar 7 = roll4 (16 hits)
    expect(snarePat.queryArc(0, 1).filter((h) => h.hasOnset())).toHaveLength(2);
    expect(snarePat.queryArc(6, 7).filter((h) => h.hasOnset())).toHaveLength(8);
    expect(snarePat.queryArc(7, 8).filter((h) => h.hasOnset())).toHaveLength(16);

    // Check soundKind sample bank mappings for snare
    for (const [kind, bank] of [
      ['clap909', 't909_cp'],
      ['indSnare', 'tind_sd'],
      ['rim', 't909_rm'],
      ['metal', 't909_cr'],
    ] as const) {
      const variantCode = compileSoundVoice(
        { ...snare, params: { ...snare.params, soundKind: kind, autoBuildRoll: false } },
        baseMeta,
        { stageBars: 8 },
      );
      expect(variantCode).toContain(bank);
    }

    const acid: Acid303SoundNode = {
      id: 'a1',
      kind: 'sound',
      soundType: 'acid303',
      role: 'bass',
      label: 'Acid',
      presetId: 'acid-303-peak',
      orbitId: 4,
      position: { x: 0, y: 0 },
      expanded: false,
      muted: false,
      solo: false,
      params: {
        wave: 'square',
        tone: 0.55,
        bite: 0.75,
        drive: 0.5,
        envDepth: 0.7,
        decay: 0.45,
        slideDensity: 0.4,
        octave: 2,
        duckDepth: 0.5,
        steps: Array.from({ length: 16 }, (_, i) => ({
          active: i % 4 === 0,
          degree: i === 8 ? 3 : 0,
          accent: i === 0,
          slide: i === 12,
        })),
      },
    };
    const acidCode = compileSoundVoice(acid, baseMeta, { stageBars: 16 });
    expect(acidCode).toContain("ftype('ladder')");
    expect(acidCode).toContain('.orbit(4)');
    const acidPat = await evalStrudelCode(acidCode);
    const acidOnsets = acidPat.queryArc(0, 1).filter((h) => h.hasOnset());
    expect(acidOnsets).toHaveLength(4);
    expect(acidOnsets[0].value.lpenv).toBeDefined();
    expect(acidOnsets[1].value.lpenv).toBeDefined();
    expect(acidOnsets[0].value.lpenv!).toBeGreaterThan(acidOnsets[1].value.lpenv!);

    const sub: SubBassSoundNode = {
      id: 'b1',
      kind: 'sound',
      soundType: 'subBass',
      role: 'bass',
      label: 'Sub',
      presetId: 'bass-ebm-drive',
      orbitId: 5,
      position: { x: 0, y: 0 },
      expanded: false,
      muted: false,
      solo: false,
      params: {
        groove: 'offbeat',
        weight: 0.85,
        tone: 0.4,
        duck: 0.7,
        subSawBlend: 0.5,
        decay: 0.45,
        barTranspose: true,
        steps: Array.from({ length: 8 }, (_, i) => ({
          active: i % 2 === 1,
          degree: 0,
        })),
      },
    };
    const subCode = compileSoundVoice(sub, baseMeta, { stageBars: 8 });
    expect(subCode).toContain('transpose("<0@4 3@2 -2@2>")');
    expect(subCode).toContain('.orbit(5)');
    const subPat = await evalStrudelCode(subCode);
    const bar0Notes = new Set(subPat.queryArc(0, 1).filter((h) => h.hasOnset()).map((h) => h.value.note));
    const bar4Notes = new Set(subPat.queryArc(4, 5).filter((h) => h.hasOnset()).map((h) => h.value.note));
    expect(bar0Notes.size).toBe(1);
    expect(bar4Notes.size).toBe(1);
    expect([...bar0Notes][0]).not.toBe([...bar4Notes][0]);

    const pad: DarkPadSoundNode = {
      id: 'p1',
      kind: 'sound',
      soundType: 'darkPad',
      role: 'space',
      label: 'Pad',
      presetId: 'pad-warehouse-stab',
      orbitId: 6,
      position: { x: 0, y: 0 },
      expanded: false,
      muted: false,
      solo: false,
      params: {
        mode: 'warehouseStab',
        darkness: 0.55,
        space: 0.65,
        motion: 0.5,
        progressionId: 'berlin_tension',
        attack: 0.1,
        release: 0.5,
        stabHits: 3,
        detune: 0.4,
        hpTrim: 0.35,
        duckDepth: 0.45,
      },
    };
    const padCode = compileSoundVoice(pad, baseMeta, { stageBars: 8 });
    expect(padCode).toContain('supersaw');
    expect(padCode).toContain('x(3,16,2)');
    expect(padCode).toContain('.orbit(6)');
    expect(padCode).not.toContain('.swingBy(');
    const padPat = await evalStrudelCode(padCode);
    const padOnsets = padPat.queryArc(0, 1).filter((h) => h.hasOnset());
    expect(padOnsets.length).toBeGreaterThanOrEqual(9); // 3 stabs x 3+ chord notes
    expect(padOnsets.every((h) => h.value._nodeId === 'p1' && h.value.orbit === 6)).toBe(true);
  });

  it('applies .late(stageEntryCycle) only when stageEntryCycle > 0 and aligns cycle phase', async () => {
    const doc = getRig('berlin-warehouse');
    const unshifted = compileStageForLive(doc, 'build', 0);
    const shifted = compileStageForLive(doc, 'build', 12);

    expect(unshifted.code).not.toContain('.late(');
    expect(shifted.code).toContain('.late(12)');

    const pat0 = await evalStrudelCode(unshifted.code);
    const pat12 = await evalStrudelCode(shifted.code);

    const onsets0 = pat0.queryArc(0, 1).filter((h) => h.hasOnset());
    const onsets12 = pat12.queryArc(12, 13).filter((h) => h.hasOnset());
    expect(onsets12.length).toBe(onsets0.length);
    expect(onsets12.length).toBeGreaterThan(0);
  });

  it('returns silence cleanly without throwing for empty stages, all-muted rigs, zero-step sounds, and unknown stageId', () => {
    const emptyDoc = getRig('empty-guided');
    const emptyPlan = compileStageForLive(emptyDoc, 'intro');
    expect(emptyPlan).toEqual({
      stageId: 'intro',
      bars: 8,
      code: 'silence',
      activeSoundIds: [],
      isSilent: true,
    });

    const baseDoc = getRig('berlin-warehouse');
    const mutedDoc: PatchDocument = {
      ...baseDoc,
      nodes: baseDoc.nodes.map((n) => (n.kind === 'sound' ? { ...n, muted: true } : n)),
    };
    const mutedPlan = compileStageForLive(mutedDoc, 'main');
    expect(mutedPlan).toEqual({
      stageId: 'main',
      bars: 16,
      code: 'silence',
      activeSoundIds: [],
      isSilent: true,
    });

    // Zero-step Sound Node
    const zeroKick: KickSoundNode = {
      ...(baseDoc.nodes.find((n) => n.id === 'kick-main') as KickSoundNode),
      params: {
        ...(baseDoc.nodes.find((n) => n.id === 'kick-main') as KickSoundNode).params,
        steps: new Array(16).fill(0),
      },
    };
    expect(compileSoundVoice(zeroKick, baseDoc.meta, { stageBars: 16 })).toBe('silence');

    // Stage with only a zero-step kick should compile cleanly to silence
    const zeroOnlyDoc: PatchDocument = {
      ...baseDoc,
      nodes: baseDoc.nodes.map((n) => (n.id === 'kick-main' ? { ...zeroKick, solo: true } : n)),
    };
    const zeroPlan = compileStageForLive(zeroOnlyDoc, 'main');
    expect(zeroPlan).toEqual({
      stageId: 'main',
      bars: 16,
      code: 'silence',
      activeSoundIds: [],
      isSilent: true,
    });

    const unknownPlan = compileStageForLive(baseDoc, 'non-existent-stage');
    expect(unknownPlan.isSilent).toBe(true);
    expect(unknownPlan.code).toBe('silence');
    expect(unknownPlan.activeSoundIds).toEqual([]);
  });

  it('isolates soloed unmuted sounds in getAudibleSoundIds and compileStageForLive', () => {
    const doc = getRig('berlin-warehouse');
    const soloAcidDoc: PatchDocument = {
      ...doc,
      nodes: doc.nodes.map((n) =>
        n.id === 'acid-main' && n.kind === 'sound' ? { ...n, solo: true } : n,
      ),
    };

    const audible = getAudibleSoundIds(soloAcidDoc);
    expect(Array.from(audible)).toEqual(['acid-main']);

    const plan = compileStageForLive(soloAcidDoc, 'main');
    expect(plan.isSilent).toBe(false);
    expect(plan.activeSoundIds).toEqual(['acid-main']);
  });

  it('exports deterministic full-song arrange(...) per track and handles unconnected/muted tracks', async () => {
    const doc = getRig('berlin-warehouse');
    const kickExport = compileTrackForExport(doc, 'kick-main');

    expect(kickExport.soundNodeId).toBe('kick-main');
    expect(kickExport.isSilent).toBe(false);
    expect(kickExport.totalBars).toBe(96);
    expect(kickExport.code).toContain('arrange(');
    expect(kickExport.stageActiveFlags).toEqual([
      { stageId: 'intro', bars: 16, active: true },
      { stageId: 'build', bars: 8, active: true },
      { stageId: 'main', bars: 16, active: true },
      { stageId: 'break', bars: 16, active: false },
      { stageId: 'build-2', bars: 8, active: true },
      { stageId: 'main-2', bars: 16, active: true },
      { stageId: 'outro', bars: 16, active: true },
    ]);

    const kickArrPat = await evalStrudelCode(kickExport.code);
    // Cycle 24 is in MAIN (active), cycle 40 is in BREAK (silent)
    expect(
      kickArrPat.queryArc(24, 25).filter((h) => h.hasOnset() && h.value._nodeId === 'kick-main').length,
    ).toBeGreaterThan(0);
    expect(kickArrPat.queryArc(40, 41).filter((h) => h.hasOnset())).toHaveLength(0);

    // Muted track export
    const mutedDoc: PatchDocument = {
      ...doc,
      nodes: doc.nodes.map((n) =>
        n.id === 'kick-main' && n.kind === 'sound' ? { ...n, muted: true } : n,
      ),
    };
    const mutedExport = compileTrackForExport(mutedDoc, 'kick-main');
    expect(mutedExport.isSilent).toBe(true);
    expect(mutedExport.code).toBe('silence');
    expect(mutedExport.totalBars).toBe(96);

    // Unconnected track export
    const unpluggedDoc: PatchDocument = {
      ...doc,
      edges: doc.edges.filter((e) => e.source !== 'pad-main'),
    };
    const unpluggedExport = compileTrackForExport(unpluggedDoc, 'pad-main');
    expect(unpluggedExport.isSilent).toBe(true);
    expect(unpluggedExport.code).toBe('silence');
    expect(unpluggedExport.totalBars).toBe(96);
  });

  it('compiles full-song pattern code with setcps, WebAudio FX header note, and evaluates all Techno starter rigs without error', async () => {
    const fullRigIds = [
      'berlin-warehouse',
      'acid-peak',
      'hypnotic-minimal',
      'industrial-90s',
      'hardgroove-drive',
      'dub-techno-deep',
    ];

    for (const rigId of fullRigIds) {
      const doc = getRig(rigId);
      const code = compileFullSongPatternCode(doc);

      expect(code).toContain(`setcps(${doc.meta.bpm}/60/4)`);
      expect(code).toContain('WebAudio DSP');
      expect(code).toContain('Filter');
      expect(code).toContain('Filter Riser');
      expect(code).toContain('Rumble');
      expect(code).toContain('Tape Delay');
      expect(code).toContain('Hall Space');
      expect(code).toContain('Drive & Chop');
      expect(code).not.toContain('\u2014');

      const pat = await evalStrudelCode(code);
      // Query MAIN stage window (cycles 24..25) to verify real musical events
      const mainHaps = pat.queryArc(24, 25).filter((h) => h.hasOnset());
      expect(mainHaps.length).toBeGreaterThan(4);
    }

    // Also verify starter-drum-kit and empty-guided evaluate cleanly
    for (const extraId of ['starter-drum-kit', 'empty-guided']) {
      const code = compileFullSongPatternCode(getRig(extraId));
      expect(code).toContain('setcps(');
      expect(code).not.toContain('\u2014');
      await evalStrudelCode(code);
    }

    // Empty-guided full song pattern should emit silence body cleanly
    const emptyFullCode = compileFullSongPatternCode(getRig('empty-guided'));
    expect(emptyFullCode).toContain('silence');
    const emptyFullPat = await evalStrudelCode(emptyFullCode);
    expect(emptyFullPat.queryArc(0, 1)).toHaveLength(0);
  });

  it('covers non-Euclidean hihat, drone/dubChord darkPad, pure sine/saw subBass, parallel kick deduplication, and zero-stab silence', async () => {
    const doc = getRig('berlin-warehouse');
    const baseMeta = doc.meta;

    // 1. Parallel kick paths (kick-main -> main AND kick-main -> fx-rumble -> main) deduplicate to 1 kick
    const parallelDoc: PatchDocument = {
      ...doc,
      edges: [
        ...doc.edges,
        { id: 'e-parallel-kick', source: 'kick-main', target: 'main' },
      ],
    };
    const parallelPlan = compileStageForLive(parallelDoc, 'main');
    expect(parallelPlan.activeSoundIds).toEqual(['kick-main', 'hat-main', 'acid-main', 'pad-main', 'bass-main', 'perc-main']);
    const parallelPat = await evalStrudelCode(parallelPlan.code);
    expect(
      parallelPat.queryArc(0, 1).filter((h) => h.hasOnset() && h.value._nodeId === 'kick-main'),
    ).toHaveLength(8); // Still 4 sample + 4 sbd (internal rumble suppressed)

    // 2. Non-Euclidean hihat (hat-berlin-offbeat) emits both t909_ch and t909_oh onsets
    const hatNode = doc.nodes.find((n) => n.id === 'hat-main') as HiHatSoundNode;
    const hatStepCode = compileSoundVoice(hatNode, baseMeta, { stageBars: 16 });
    expect(hatStepCode).toContain('t909_ch');
    expect(hatStepCode).toContain('t909_oh');
    expect(hatStepCode).toContain('.pan("');
    const hatStepPat = await evalStrudelCode(hatStepCode);
    const hatOnsets = hatStepPat.queryArc(0, 1).filter((h) => h.hasOnset());
    expect(hatOnsets.some((h) => h.value.s === 't909_ch')).toBe(true);
    expect(hatOnsets.some((h) => h.value.s === 't909_oh')).toBe(true);

    // 3. DarkPad drone & dubChord modes + 0 stabHits silence
    const padNode = doc.nodes.find((n) => n.id === 'pad-main') as DarkPadSoundNode;
    const droneCode = compileSoundVoice(padNode, baseMeta, { stageBars: 8 });
    const dronePat = await evalStrudelCode(droneCode);
    expect(dronePat.queryArc(0, 1).filter((h) => h.hasOnset()).length).toBeGreaterThanOrEqual(4);

    const dubPad: DarkPadSoundNode = {
      ...padNode,
      params: { ...padNode.params, mode: 'dubChord', stabHits: 2 },
    };
    const dubPat = await evalStrudelCode(compileSoundVoice(dubPad, baseMeta, { stageBars: 8 }));
    expect(dubPat.queryArc(0, 1).filter((h) => h.hasOnset()).length).toBeGreaterThanOrEqual(6);

    const zeroStabPad: DarkPadSoundNode = {
      ...padNode,
      params: { ...padNode.params, mode: 'warehouseStab', stabHits: 0 },
    };
    expect(compileSoundVoice(zeroStabPad, baseMeta, { stageBars: 8 })).toBe('silence');

    // 4. Hypnotic Minimal 16-step rolling16 subBass + pure sine + pure sawtooth
    const minDoc = getRig('hypnotic-minimal');
    const minSub = minDoc.nodes.find((n) => n.id === 'sub-min') as SubBassSoundNode;
    const minSubPat = await evalStrudelCode(
      compileSoundVoice(minSub, minDoc.meta, { stageBars: 16 }),
    );
    expect(minSubPat.queryArc(0, 1).filter((h) => h.hasOnset()).length).toBe(24); // 12 active steps x 2 layers (sine + saw)

    const pureSineSub: SubBassSoundNode = {
      ...minSub,
      params: { ...minSub.params, subSawBlend: 0 },
    };
    expect(compileSoundVoice(pureSineSub, minDoc.meta, { stageBars: 16 })).not.toContain('sawtooth');

    const pureSawSub: SubBassSoundNode = {
      ...minSub,
      params: { ...minSub.params, subSawBlend: 1 },
    };
    expect(compileSoundVoice(pureSawSub, minDoc.meta, { stageBars: 16 })).not.toContain("'sine'");

    // 5. Kick without sub or rumble
    const kickNode = doc.nodes.find((n) => n.id === 'kick-main') as KickSoundNode;
    const dryKick: KickSoundNode = {
      ...kickNode,
      params: { ...kickNode.params, subBlend: 0, rumble: 0, drive: 0 },
    };
    const dryKickCode = compileSoundVoice(dryKick, baseMeta, { stageBars: 16 });
    expect(dryKickCode).not.toContain('sbd');
    expect(dryKickCode).not.toContain('stack(');
    const dryKickPat = await evalStrudelCode(dryKickCode);
    expect(dryKickPat.queryArc(0, 1).filter((h) => h.hasOnset())).toHaveLength(4);
  });
});
