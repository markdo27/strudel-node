import { describe, it, expect } from 'vitest';
import {
  SOUND_TYPE_TO_ROLE,
  validatePatchDocument,
  type FxNode,
  type FxNodeType,
  type PatchDocument,
  type SoundNode,
  type SoundNodeType,
} from '../../src/model/schema';
import { analyzeTopology } from '../../src/model/topology';
import {
  SOUND_PRESETS,
  getPresetById,
  getPresetsBySoundType,
  type TechnoVibe,
} from '../../src/presets/sound-presets';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';
import {
  TRANSITION_KITS,
  getSuggestedPresetsForStage,
} from '../../src/presets/transition-kits';
import { mutateSoundNode } from '../../src/presets/inspire';
import { computeSmartGuide } from '../../src/model/smart-guide';

function makeDeterministicRng(seed = 1337): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function buildMinimalDocWithNode(node: SoundNode | FxNode): PatchDocument {
  return {
    schemaVersion: 1,
    meta: {
      name: 'Test Patch',
      bpm: 134,
      rootNote: 'F',
      scale: 'minor',
      swing: 0.08,
      autoSidechain: true,
    },
    transport: {
      playMode: 'loop',
      activeStageId: 'main',
      stageQuantize: 'bar',
      editQuantize: 'beat',
    },
    stageOrder: ['main'],
    nodes: [
      node,
      {
        id: 'main',
        kind: 'stage',
        stageKind: 'main',
        label: 'MAIN',
        bars: 16,
        position: { x: 820, y: 300 },
      },
      {
        id: 'master',
        kind: 'master',
        label: 'Master',
        gain: 0.9,
        position: { x: 820, y: 740 },
      },
    ],
    edges: [{ id: 'e1', source: node.id, target: 'main' }],
  };
}

describe('sound-presets', () => {
  it('contains at least 24 curated presets covering all 6 sound types, 6 fx types, and 4 techno vibes', () => {
    expect(SOUND_PRESETS.length).toBeGreaterThanOrEqual(24);

    const ids = new Set<string>();
    const soundTypes = new Set<SoundNodeType>();
    const fxTypes = new Set<FxNodeType>();
    const vibes = new Set<TechnoVibe>();

    for (const preset of SOUND_PRESETS) {
      expect(ids.has(preset.id)).toBe(false);
      ids.add(preset.id);
      vibes.add(preset.vibe);

      expect(preset.name).not.toContain('\u2014');
      expect(preset.description).not.toContain('\u2014');
      expect(preset.name).not.toMatch(/\b(strudel|dsp|hush|orbit|cps|biquad)\b/i);
      expect(preset.description).not.toMatch(/\b(strudel|dsp|hush|orbit|cps|biquad)\b/i);

      if (preset.kind === 'sound') {
        soundTypes.add(preset.soundType);
        expect(preset.role).toBe(SOUND_TYPE_TO_ROLE[preset.soundType]);
      } else {
        fxTypes.add(preset.fxType);
      }
    }

    expect(soundTypes).toEqual(
      new Set<SoundNodeType>(['kick', 'hihat', 'snare', 'acid303', 'subBass', 'darkPad']),
    );
    expect(fxTypes).toEqual(
      new Set<FxNodeType>(['filter', 'filterRiser', 'rumble', 'tapeDelay', 'hallSpace', 'driveChop']),
    );
    expect(vibes).toEqual(new Set<TechnoVibe>(['warehouse', 'acid', 'minimal', 'industrial']));
  });

  it('includes all required preset IDs and lookup helpers work cleanly', () => {
    const requiredIds = [
      'fx-tape-delay',
      'fx-filter-riser',
      'fx-rumble',
      'fx-hall-space',
      'fx-filter',
      'fx-drive-chop',
      'kick-warehouse-909',
      'hat-berlin-offbeat',
      'clap-industrial-909',
      'acid-303-peak',
      'bass-rolling-sub',
      'pad-fm9-drone',
    ];

    for (const id of requiredIds) {
      const found = getPresetById(id);
      expect(found, `Expected preset ${id} to exist`).toBeDefined();
      expect(found!.id).toBe(id);
    }

    expect(getPresetById('nonexistent-preset-id')).toBeUndefined();

    const allSoundTypes: SoundNodeType[] = ['kick', 'hihat', 'snare', 'acid303', 'subBass', 'darkPad'];
    for (const st of allSoundTypes) {
      const matches = getPresetsBySoundType(st);
      expect(matches.length).toBeGreaterThanOrEqual(2);
      for (const m of matches) {
        expect(m.kind).toBe('sound');
        expect(m.soundType).toBe(st);
      }
    }
  });

  it('instantiates valid PatchDocument nodes from every preset', () => {
    for (const preset of SOUND_PRESETS) {
      const node: SoundNode | FxNode =
        preset.kind === 'sound'
          ? ({
              id: `node-${preset.id}`,
              kind: 'sound',
              soundType: preset.soundType,
              role: preset.role,
              label: preset.name,
              presetId: preset.id,
              orbitId: 1,
              position: { x: 100, y: 120 },
              expanded: false,
              muted: false,
              solo: false,
              params: structuredClone(preset.params),
            } as SoundNode)
          : ({
              id: `node-${preset.id}`,
              kind: 'fx',
              fxType: preset.fxType,
              label: preset.name,
              presetId: preset.id,
              position: { x: 460, y: 120 },
              bypassed: false,
              params: structuredClone(preset.params),
            } as FxNode);

      const res = validatePatchDocument(buildMinimalDocWithNode(node));
      expect(res.ok, `Preset ${preset.id} failed validation`).toBe(true);
    }
  });
});

describe('starter-rigs', () => {
  it('provides exactly 8 curated starter rigs with valid PatchDocuments, a full song, and unique sequential orbitIds', () => {
    expect(STARTER_RIGS).toHaveLength(8);

    const expectedIds = [
      'berlin-warehouse',
      'acid-peak',
      'hypnotic-minimal',
      'industrial-90s',
      'hardgroove-drive',
      'dub-techno-deep',
      'starter-drum-kit',
      'empty-guided',
    ];
    expect(STARTER_RIGS.map((r) => r.id)).toEqual(expectedIds);

    for (const rig of STARTER_RIGS) {
      expect(rig.name).not.toContain('\u2014');
      expect(rig.description).not.toContain('\u2014');

      const doc1 = rig.build();
      const doc2 = rig.build();

      expect(doc1).not.toBe(doc2);
      expect(validatePatchDocument(doc1).ok, `Rig ${rig.id} invalid`).toBe(true);
      expect(doc1.meta.bpm).toBe(rig.bpm);

      const stages = doc1.nodes.filter((n) => n.kind === 'stage');
      const masters = doc1.nodes.filter((n) => n.kind === 'master');
      const sounds = doc1.nodes.filter((n): n is SoundNode => n.kind === 'sound');
      const fxs = doc1.nodes.filter((n): n is FxNode => n.kind === 'fx');

      // Every set is a 96-bar song in seven parts; the empty canvas keeps the short spine.
      const isEmpty = rig.id === 'empty-guided';
      expect(stages).toHaveLength(isEmpty ? 5 : 7);
      expect(masters).toHaveLength(1);
      expect(stages.reduce((acc, s) => acc + s.bars, 0)).toBe(isEmpty ? 48 : 96);

      // Unique sequential orbitIds starting at 1
      const orbitIds = sounds.map((s) => s.orbitId).sort((a, b) => a - b);
      expect(orbitIds).toEqual(sounds.map((_, idx) => idx + 1));

      // Non-overlapping canvas positions and clean column layout
      const coordKeys = new Set<string>();
      for (const n of doc1.nodes) {
        const key = `${n.position.x},${n.position.y}`;
        expect(coordKeys.has(key), `Overlapping coords in ${rig.id}: ${key}`).toBe(false);
        coordKeys.add(key);
      }
      for (const s of sounds) {
        expect(s.position.x).toBeGreaterThanOrEqual(40);
        expect(s.position.x).toBeLessThanOrEqual(320);
      }
      for (const fx of fxs) {
        expect(fx.position.x).toBeGreaterThanOrEqual(430);
        expect(fx.position.x).toBeLessThanOrEqual(800);
      }
      // Two FX columns must sit a full card width apart (cards are up to 290px)
      const fxColumns = [...new Set(fxs.map((fx) => fx.position.x))].sort((a, b) => a - b);
      for (let i = 1; i < fxColumns.length; i++) {
        expect(fxColumns[i] - fxColumns[i - 1]).toBeGreaterThanOrEqual(290);
      }
      for (const st of stages) {
        expect(st.position.x).toBe(1100);
      }
      expect(masters[0].position.x).toBe(1100);
      expect(masters[0].position.y).toBeGreaterThan(
        Math.max(...stages.map((s) => s.position.y)),
      );

      // Fresh deep clone check
      if (sounds.length > 0) {
        sounds[0].label = 'MUTATED';
        const freshSounds = doc2.nodes.filter((n): n is SoundNode => n.kind === 'sound');
        expect(freshSounds[0].label).not.toBe('MUTATED');
      }
    }
  });

  it('configures berlin-warehouse and empty-guided per spec', () => {
    const berlinRig = STARTER_RIGS.find((r) => r.id === 'berlin-warehouse')!;
    const berlin = berlinRig.build();
    expect(berlin.meta.bpm).toBe(134);
    expect(berlin.meta.rootNote).toBe('F');
    expect(berlin.meta.scale).toBe('minor');
    expect(berlin.transport.activeStageId).toBe('main');

    const analysis = analyzeTopology(berlin);
    expect(analysis.stageRoles.main.has('pulse')).toBe(true);
    expect(analysis.stageRoles.main.has('top')).toBe(true);
    expect(analysis.stageRoles.main.has('bass')).toBe(true);
    expect(analysis.stageRoles.break.has('space')).toBe(true);
    expect(analysis.stageRoles.break.has('pulse')).toBe(false);
    expect(analysis.stageRoles.intro.has('pulse')).toBe(true);
    expect(analysis.stageRoles.intro.has('top')).toBe(true);
    expect(analysis.stageRoles.build.has('pulse')).toBe(true);
    expect(analysis.stageRoles.build.has('tension')).toBe(true);
    expect(analysis.stageRoles['main-2'].has('space')).toBe(true);
    expect(analysis.stageRoles.outro.has('pulse')).toBe(true);

    const emptyRig = STARTER_RIGS.find((r) => r.id === 'empty-guided')!;
    const empty = emptyRig.build();
    expect(empty.nodes.filter((n) => n.kind === 'sound' || n.kind === 'fx')).toHaveLength(0);
    expect(empty.nodes).toHaveLength(6); // 5 stages + 1 master
    expect(empty.transport.activeStageId).toBe('intro');
  });
});

describe('transition-kits', () => {
  it('defines exactly 4 transition kits referencing valid presets', () => {
    expect(TRANSITION_KITS).toHaveLength(4);
    expect(TRANSITION_KITS.map((k) => k.id)).toEqual([
      'build-tension',
      'warehouse-rumble',
      'atmospheric-break',
      'dub-echo-stab',
    ]);

    for (const kit of TRANSITION_KITS) {
      expect(kit.kind).toBe('kit');
      expect(kit.name).not.toContain('\u2014');
      expect(kit.description).not.toContain('\u2014');
      expect(kit.presetIds.length).toBeGreaterThanOrEqual(2);
      for (const pid of kit.presetIds) {
        expect(getPresetById(pid), `Missing preset ${pid} in kit ${kit.id}`).toBeDefined();
      }
    }
  });

  it('surfaces matching Transition Kits first in getSuggestedPresetsForStage', () => {
    const buildSuggestions = getSuggestedPresetsForStage('build', ['tension']);
    expect(buildSuggestions.length).toBeGreaterThan(0);
    expect(buildSuggestions[0].id).toBe('build-tension');
    expect(buildSuggestions.some((item) => item.id === 'build-tension')).toBe(true);

    const breakSuggestions = getSuggestedPresetsForStage('break', ['space']);
    expect(breakSuggestions.length).toBeGreaterThan(0);
    expect(breakSuggestions[0].id).toBe('atmospheric-break');
    expect(breakSuggestions.some((item) => item.id === 'atmospheric-break')).toBe(true);

    const mainSuggestions = getSuggestedPresetsForStage('main', ['pulse']);
    expect(mainSuggestions[0].id).toBe('warehouse-rumble');
  });
});

describe('inspire mutator', () => {
  it('mutates all 6 sound types immutably while preserving identity and safe musical bounds', () => {
    const allTypes: SoundNodeType[] = ['kick', 'hihat', 'snare', 'acid303', 'subBass', 'darkPad'];
    const rng = makeDeterministicRng(42);

    for (const st of allTypes) {
      const preset = getPresetsBySoundType(st)[0];
      expect(preset).toBeDefined();
      const original = {
        id: `test-${st}`,
        kind: 'sound',
        soundType: preset.soundType,
        role: preset.role,
        label: preset.name,
        presetId: preset.id,
        orbitId: 3,
        position: { x: 120, y: 240 },
        expanded: false,
        muted: false,
        solo: false,
        params: structuredClone(preset.params),
      } as SoundNode;

      const snapshotBefore = JSON.stringify(original);
      const mutated = mutateSoundNode(original, rng);

      expect(JSON.stringify(original)).toBe(snapshotBefore);
      expect(mutated).not.toBe(original);
      expect(mutated.id).toBe(original.id);
      expect(mutated.soundType).toBe(original.soundType);
      expect(mutated.orbitId).toBe(original.orbitId);
      expect(mutated.position).toEqual(original.position);

      switch (mutated.soundType) {
        case 'kick': {
          const p = mutated.params;
          expect(p.steps).toHaveLength(16);
          expect(p.steps.filter((v) => v > 0).length).toBeGreaterThanOrEqual(2);
          expect(p.punch).toBeGreaterThanOrEqual(0.2);
          expect(p.punch).toBeLessThanOrEqual(0.9);
          expect(p.rumble).toBeGreaterThanOrEqual(0.2);
          expect(p.rumble).toBeLessThanOrEqual(0.9);
          expect(p.drive).toBeGreaterThanOrEqual(0.2);
          expect(p.drive).toBeLessThanOrEqual(0.9);
          for (const val of [p.subBlend, p.subDecay, p.pitchPunch, p.rumbleTone]) {
            expect(val).toBeGreaterThanOrEqual(0);
            expect(val).toBeLessThanOrEqual(1);
          }
          break;
        }
        case 'hihat': {
          const p = mutated.params;
          expect(p.steps).toHaveLength(16);
          expect(p.steps.some((v) => v > 0)).toBe(true);
          expect(p.euclideanHits).toBeGreaterThanOrEqual(5);
          expect(p.euclideanHits).toBeLessThanOrEqual(13);
          expect(p.openness).toBeGreaterThanOrEqual(0.2);
          expect(p.openness).toBeLessThanOrEqual(0.92);
          expect(p.movement).toBeGreaterThanOrEqual(0.2);
          expect(p.movement).toBeLessThanOrEqual(0.92);
          expect(p.brightness).toBeGreaterThanOrEqual(0.2);
          expect(p.brightness).toBeLessThanOrEqual(0.92);
          for (const val of [p.closedOpenBlend, p.stereoDrift, p.hpTrim]) {
            expect(val).toBeGreaterThanOrEqual(0);
            expect(val).toBeLessThanOrEqual(1);
          }
          break;
        }
        case 'snare': {
          const p = mutated.params;
          expect(p.steps).toHaveLength(16);
          expect(p.steps.filter((v) => v > 0).length).toBeGreaterThanOrEqual(2);
          expect(p.snap).toBeGreaterThanOrEqual(0.15);
          expect(p.snap).toBeLessThanOrEqual(0.9);
          expect(p.space).toBeGreaterThanOrEqual(0.15);
          expect(p.space).toBeLessThanOrEqual(0.9);
          expect(p.fill).toBeGreaterThanOrEqual(0.15);
          expect(p.fill).toBeLessThanOrEqual(0.9);
          for (const val of [p.bpTone, p.pitch]) {
            expect(val).toBeGreaterThanOrEqual(0);
            expect(val).toBeLessThanOrEqual(1);
          }
          break;
        }
        case 'acid303': {
          const p = mutated.params;
          expect(p.steps).toHaveLength(16);
          const active = p.steps.filter((s) => s.active);
          expect(active.length).toBeGreaterThanOrEqual(5);
          const allowedDegrees = new Set([0, 2, 3, 4, 6, 7]);
          for (const s of p.steps) {
            expect(allowedDegrees.has(s.degree)).toBe(true);
          }
          expect(p.tone).toBeGreaterThanOrEqual(0.25);
          expect(p.tone).toBeLessThanOrEqual(0.9);
          expect(p.bite).toBeGreaterThanOrEqual(0.25);
          expect(p.bite).toBeLessThanOrEqual(0.9);
          expect(p.drive).toBeGreaterThanOrEqual(0.25);
          expect(p.drive).toBeLessThanOrEqual(0.9);
          for (const val of [p.envDepth, p.decay, p.slideDensity, p.duckDepth]) {
            expect(val).toBeGreaterThanOrEqual(0);
            expect(val).toBeLessThanOrEqual(1);
          }
          break;
        }
        case 'subBass': {
          const p = mutated.params;
          expect(p.steps.length).toBeGreaterThanOrEqual(8);
          expect(p.steps.some((s) => s.active)).toBe(true);
          const allowedDegrees = new Set([0, 2, 4, 6]);
          for (const s of p.steps) {
            expect(allowedDegrees.has(s.degree)).toBe(true);
          }
          expect(p.weight).toBeGreaterThanOrEqual(0.25);
          expect(p.weight).toBeLessThanOrEqual(0.9);
          expect(p.tone).toBeGreaterThanOrEqual(0.25);
          expect(p.tone).toBeLessThanOrEqual(0.9);
          expect(p.duck).toBeGreaterThanOrEqual(0.25);
          expect(p.duck).toBeLessThanOrEqual(0.9);
          for (const val of [p.subSawBlend, p.decay]) {
            expect(val).toBeGreaterThanOrEqual(0);
            expect(val).toBeLessThanOrEqual(1);
          }
          break;
        }
        case 'darkPad': {
          const p = mutated.params;
          expect(['drone', 'dubChord', 'warehouseStab']).toContain(p.mode);
          expect(['fm9_drone', 'dub_minor', 'berlin_tension', 'hypnotic_fifth']).toContain(
            p.progressionId,
          );
          expect(p.darkness).toBeGreaterThanOrEqual(0.25);
          expect(p.darkness).toBeLessThanOrEqual(0.92);
          expect(p.space).toBeGreaterThanOrEqual(0.25);
          expect(p.space).toBeLessThanOrEqual(0.92);
          expect(p.motion).toBeGreaterThanOrEqual(0.25);
          expect(p.motion).toBeLessThanOrEqual(0.92);
          for (const val of [p.attack, p.release, p.detune, p.hpTrim, p.duckDepth]) {
            expect(val).toBeGreaterThanOrEqual(0);
            expect(val).toBeLessThanOrEqual(1);
          }
          break;
        }
      }
    }
  });
});

describe('smart-guide', () => {
  const emptyRig = STARTER_RIGS.find((r) => r.id === 'empty-guided')!;

  function makeSoundFromPreset(id: string, presetId: string, orbitId: number): SoundNode {
    const preset = getPresetById(presetId)!;
    if (preset.kind !== 'sound') throw new Error(`Not a sound preset: ${presetId}`);
    return {
      id,
      kind: 'sound',
      soundType: preset.soundType,
      role: preset.role,
      label: preset.name,
      presetId: preset.id,
      orbitId,
      position: { x: 80, y: orbitId * 140 },
      expanded: false,
      muted: false,
      solo: false,
      params: structuredClone(preset.params),
    } as SoundNode;
  }

  it('guides empty canvas to add a Kick', () => {
    const doc = emptyRig.build();
    const advice = computeSmartGuide(doc, analyzeTopology(doc));
    expect(advice.stageId).toBe('intro');
    expect(advice.stageLabel).toBe('INTRO');
    expect(advice.message).not.toContain('\u2014');
    expect(advice.quickAction?.kind).toBe('add-preset');
    expect(advice.quickAction?.presetId).toBe('kick-warehouse-909');
  });

  it('guides kick-only canvas to add a Hi-Hat', () => {
    const doc = emptyRig.build();
    doc.nodes.push(makeSoundFromPreset('kick-1', 'kick-warehouse-909', 1));
    doc.edges.push({ id: 'e1', source: 'kick-1', target: 'intro' });

    const advice = computeSmartGuide(doc, analyzeTopology(doc));
    expect(advice.message).not.toContain('\u2014');
    expect(advice.quickAction?.kind).toBe('add-preset');
    expect(advice.quickAction?.presetId).toBe('hat-berlin-offbeat');
  });

  it('guides drums-only MAIN to add Acid 303', () => {
    const drumRig = STARTER_RIGS.find((r) => r.id === 'starter-drum-kit')!;
    const doc = drumRig.build();
    doc.transport.activeStageId = 'main';

    const advice = computeSmartGuide(doc, analyzeTopology(doc));
    expect(advice.stageId).toBe('main');
    expect(advice.quickAction?.kind).toBe('add-preset');
    expect(advice.quickAction?.presetId).toBe('acid-303-peak');
    expect(advice.quickAction?.targetStageId).toBe('main');
  });

  it('suggests unplugging Kick when BREAK has Kick wired', () => {
    const doc = emptyRig.build();
    doc.transport.activeStageId = 'break';
    doc.nodes.push(
      makeSoundFromPreset('kick-1', 'kick-warehouse-909', 1),
      makeSoundFromPreset('hat-1', 'hat-berlin-offbeat', 2),
    );
    doc.edges.push(
      { id: 'e1', source: 'kick-1', target: 'break' },
      { id: 'e2', source: 'hat-1', target: 'break' },
    );

    const advice = computeSmartGuide(doc, analyzeTopology(doc));
    expect(advice.stageId).toBe('break');
    expect(advice.quickAction?.kind).toBe('unplug-kick');
    expect(advice.quickAction?.targetStageId).toBe('break');
  });

  it('suggests Build-Up Tension Kit on BUILD without tension', () => {
    const doc = emptyRig.build();
    doc.transport.activeStageId = 'build';
    doc.nodes.push(
      makeSoundFromPreset('kick-1', 'kick-warehouse-909', 1),
      makeSoundFromPreset('hat-1', 'hat-berlin-offbeat', 2),
    );
    doc.edges.push(
      { id: 'e1', source: 'kick-1', target: 'build' },
      { id: 'e2', source: 'hat-1', target: 'build' },
    );

    const advice = computeSmartGuide(doc, analyzeTopology(doc));
    expect(advice.stageId).toBe('build');
    expect(advice.quickAction?.kind).toBe('add-kit');
    expect(advice.quickAction?.kitId).toBe('build-tension');
    expect(advice.quickAction?.targetStageId).toBe('build');
  });

  it('suggests Atmospheric Break Kit on BREAK without space and Clap on MAIN without perc', () => {
    const doc = emptyRig.build();
    doc.transport.activeStageId = 'break';
    doc.nodes.push(
      makeSoundFromPreset('kick-1', 'kick-warehouse-909', 1),
      makeSoundFromPreset('hat-1', 'hat-berlin-offbeat', 2),
    );
    doc.edges.push(
      { id: 'e1', source: 'kick-1', target: 'main' },
      { id: 'e2', source: 'hat-1', target: 'break' },
    );

    const breakAdvice = computeSmartGuide(doc, analyzeTopology(doc));
    expect(breakAdvice.quickAction?.kind).toBe('add-kit');
    expect(breakAdvice.quickAction?.kitId).toBe('atmospheric-break');

    const berlinFull = STARTER_RIGS.find((r) => r.id === 'berlin-warehouse')!.build();
    const berlinDoc = { ...berlinFull, edges: berlinFull.edges.filter((e) => e.source !== 'perc-main') };
    const mainAdvice = computeSmartGuide(berlinDoc, analyzeTopology(berlinDoc));
    expect(mainAdvice.quickAction?.kind).toBe('add-preset');
    expect(mainAdvice.quickAction?.presetId).toBe('clap-industrial-909');

    // Step 8: Complete MAIN returns encouraging performance tip without quickAction
    const completeDoc = STARTER_RIGS.find((r) => r.id === 'acid-peak')!.build();
    completeDoc.nodes.push(makeSoundFromPreset('pad-extra', 'pad-fm9-drone', 6));
    completeDoc.edges.push({ id: 'e-extra', source: 'pad-extra', target: 'main' });
    const completeAdvice = computeSmartGuide(completeDoc, analyzeTopology(completeDoc));
    expect(completeAdvice.stageId).toBe('main');
    expect(completeAdvice.quickAction).toBeUndefined();
    expect(completeAdvice.message).not.toContain('\u2014');
    expect(completeAdvice.message).not.toMatch(/\b(strudel|dsp|hush|orbit|cps|biquad)\b/i);
  });
});

describe('inspire extreme rng bounds', () => {
  it('stays within safe musical bounds even under extreme rng values 0 and 0.999999', () => {
    const allTypes: SoundNodeType[] = ['kick', 'hihat', 'snare', 'acid303', 'subBass', 'darkPad'];
    for (const extreme of [0, 0.999999]) {
      const rng = () => extreme;
      for (const st of allTypes) {
        const preset = getPresetsBySoundType(st)[0];
        const original = {
          id: `ext-${st}`,
          kind: 'sound',
          soundType: preset.soundType,
          role: preset.role,
          label: preset.name,
          presetId: preset.id,
          orbitId: 1,
          position: { x: 80, y: 120 },
          expanded: false,
          muted: false,
          solo: false,
          params: structuredClone(preset.params),
        } as SoundNode;
        const mutated = mutateSoundNode(original, rng);
        const doc = buildMinimalDocWithNode(mutated);
        expect(validatePatchDocument(doc).ok).toBe(true);
      }
    }
  });
});
