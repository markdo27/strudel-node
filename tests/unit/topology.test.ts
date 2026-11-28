import { describe, it, expect } from 'vitest';
import {
  ROOT_NOTES,
  SCALE_INTERVALS,
  degreeToNote,
  chordProgressionNotes,
  noteNameToMidi,
} from '../../src/model/scales';
import {
  SOUND_TYPE_TO_ROLE,
  STAGE_RECOMMENDED_ROLES,
  validatePatchDocument,
  type PatchDocument,
  type StudioNode,
  type StudioEdge,
  type KickSoundNode,
  type HiHatSoundNode,
  type SnareSoundNode,
  type Acid303SoundNode,
  type SubBassSoundNode,
  type DarkPadSoundNode,
  type FilterFxNode,
  type FilterRiserFxNode,
  type RumbleFxNode,
  type TapeDelayFxNode,
  type HallSpaceFxNode,
  type DriveChopFxNode,
  type StageNode,
  type MasterNode,
} from '../../src/model/schema';
import { canConnect, analyzeTopology } from '../../src/model/topology';

function makeKick(id = 'kick', overrides: Partial<KickSoundNode> = {}): KickSoundNode {
  return {
    id,
    kind: 'sound',
    soundType: 'kick',
    role: 'pulse',
    label: 'Kick',
    presetId: '909_warehouse',
    orbitId: 0,
    position: { x: 100, y: 100 },
    expanded: false,
    muted: false,
    solo: false,
    params: {
      sampleBank: 't909_bd',
      sampleIndex: 0,
      punch: 0.75,
      rumble: 0.5,
      drive: 0.3,
      subBlend: 0.6,
      subDecay: 0.4,
      pitchPunch: 0.5,
      rumbleTone: 0.4,
      sidechainTrigger: true,
      steps: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
    },
    ...overrides,
  };
}

function makeHiHat(id = 'hihat', overrides: Partial<HiHatSoundNode> = {}): HiHatSoundNode {
  return {
    id,
    kind: 'sound',
    soundType: 'hihat',
    role: 'top',
    label: 'HiHat',
    presetId: '909_offbeat',
    orbitId: 1,
    position: { x: 100, y: 220 },
    expanded: false,
    muted: false,
    solo: false,
    params: {
      closedIndex: 0,
      openIndex: 0,
      openness: 0.4,
      movement: 0.5,
      brightness: 0.6,
      closedOpenBlend: 0.35,
      euclideanEnabled: false,
      euclideanHits: 5,
      euclideanSteps: 16,
      euclideanRotate: 0,
      stereoDrift: 0.25,
      hpTrim: 0.3,
      steps: [0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 2, 0],
    },
    ...overrides,
  };
}

function makeSnare(id = 'snare', overrides: Partial<SnareSoundNode> = {}): SnareSoundNode {
  return {
    id,
    kind: 'sound',
    soundType: 'snare',
    role: 'perc',
    label: 'Snare',
    presetId: '909_clap',
    orbitId: 2,
    position: { x: 100, y: 340 },
    expanded: false,
    muted: false,
    solo: false,
    params: {
      soundKind: 'clap909',
      sampleIndex: 0,
      snap: 0.7,
      space: 0.3,
      fill: 0.2,
      bpTone: 0.5,
      pitch: 0.5,
      autoBuildRoll: false,
      steps: [0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0],
    },
    ...overrides,
  };
}

function makeAcid(id = 'acid', overrides: Partial<Acid303SoundNode> = {}): Acid303SoundNode {
  return {
    id,
    kind: 'sound',
    soundType: 'acid303',
    role: 'bass',
    label: 'Acid 303',
    presetId: 'acid_berlin',
    orbitId: 3,
    position: { x: 100, y: 460 },
    expanded: false,
    muted: false,
    solo: false,
    params: {
      wave: 'sawtooth',
      tone: 0.5,
      bite: 0.6,
      drive: 0.4,
      envDepth: 0.7,
      decay: 0.4,
      slideDensity: 0.3,
      octave: 2,
      duckDepth: 0.5,
      steps: Array.from({ length: 16 }, (_, i) => ({
        active: i % 2 === 0,
        degree: i % 4 === 0 ? 0 : 2,
        accent: i % 4 === 0,
        slide: i % 8 === 6,
      })),
    },
    ...overrides,
  };
}

function makeSubBass(id = 'sub', overrides: Partial<SubBassSoundNode> = {}): SubBassSoundNode {
  return {
    id,
    kind: 'sound',
    soundType: 'subBass',
    role: 'bass',
    label: 'Sub Bass',
    presetId: 'offbeat_sub',
    orbitId: 4,
    position: { x: 100, y: 580 },
    expanded: false,
    muted: false,
    solo: false,
    params: {
      groove: 'offbeat',
      weight: 0.8,
      tone: 0.35,
      duck: 0.7,
      subSawBlend: 0.25,
      decay: 0.45,
      barTranspose: false,
      steps: Array.from({ length: 8 }, (_, i) => ({
        active: i % 2 === 1,
        degree: 0,
      })),
    },
    ...overrides,
  };
}

function makeDarkPad(id = 'pad', overrides: Partial<DarkPadSoundNode> = {}): DarkPadSoundNode {
  return {
    id,
    kind: 'sound',
    soundType: 'darkPad',
    role: 'space',
    label: 'Dark Pad',
    presetId: 'dub_chords',
    orbitId: 5,
    position: { x: 100, y: 700 },
    expanded: false,
    muted: false,
    solo: false,
    params: {
      mode: 'dubChord',
      darkness: 0.65,
      space: 0.7,
      motion: 0.4,
      progressionId: 'fm9_drone',
      attack: 0.3,
      release: 0.6,
      stabHits: 2,
      detune: 0.3,
      hpTrim: 0.3,
      duckDepth: 0.4,
    },
    ...overrides,
  };
}

function makeFilterFx(id = 'fx_filter', bypassed = false): FilterFxNode {
  return {
    id,
    kind: 'fx',
    fxType: 'filter',
    label: 'Filter',
    presetId: 'lp_sweep',
    position: { x: 400, y: 100 },
    bypassed,
    params: { mode: 'lowpass', tone: 0.55, resonance: 0.35, autoMove: 0.2 },
  };
}

function makeFilterRiserFx(
  id = 'fx_riser',
  noiseLift = 0.6,
  bypassed = false,
): FilterRiserFxNode {
  return {
    id,
    kind: 'fx',
    fxType: 'filterRiser',
    label: 'Filter Riser',
    presetId: 'build_riser',
    position: { x: 400, y: 200 },
    bypassed,
    params: { shape: 'openUp', startHz: 220, endHz: 9500, noiseLift },
  };
}

function makeRumbleFx(id = 'fx_rumble', bypassed = false): RumbleFxNode {
  return {
    id,
    kind: 'fx',
    fxType: 'rumble',
    label: 'Rumble',
    presetId: 'warehouse_rumble',
    position: { x: 400, y: 300 },
    bypassed,
    params: { subLevel: 0.7, roomSize: 0.6, tone: 0.35, dryPass: true },
  };
}

function makeTapeDelayFx(id = 'fx_delay', bypassed = false): TapeDelayFxNode {
  return {
    id,
    kind: 'fx',
    fxType: 'tapeDelay',
    label: 'Tape Delay',
    presetId: 'dub_3_16',
    position: { x: 400, y: 400 },
    bypassed,
    params: { sync: '3/16', echoes: 0.55, mix: 0.45, darkness: 0.5 },
  };
}

function makeHallSpaceFx(id = 'fx_hall', bypassed = false): HallSpaceFxNode {
  return {
    id,
    kind: 'fx',
    fxType: 'hallSpace',
    label: 'Hall Space',
    presetId: 'berlin_hall',
    position: { x: 400, y: 500 },
    bypassed,
    params: { size: 0.75, mix: 0.4, lowCutHz: 180 },
  };
}

function makeDriveChopFx(id = 'fx_drive', bypassed = false): DriveChopFxNode {
  return {
    id,
    kind: 'fx',
    fxType: 'driveChop',
    label: 'Drive Chop',
    presetId: 'grit_16',
    position: { x: 400, y: 600 },
    bypassed,
    params: { grit: 0.5, chop: '16th', mix: 0.6 },
  };
}

function makeStage(id: string, stageKind: StageNode['stageKind'], bars: StageNode['bars'] = 16): StageNode {
  return {
    id,
    kind: 'stage',
    stageKind,
    label: id.toUpperCase(),
    bars,
    position: { x: 750, y: 200 },
  };
}

function makeMaster(id = 'master'): MasterNode {
  return {
    id,
    kind: 'master',
    label: 'Master',
    gain: 0.9,
    position: { x: 1050, y: 250 },
  };
}

function makeDoc(nodes: StudioNode[], edges: StudioEdge[], stageOrder?: string[]): PatchDocument {
  const stages = stageOrder ?? nodes.filter((n) => n.kind === 'stage').map((n) => n.id);
  return {
    schemaVersion: 1,
    meta: {
      name: 'Berlin Test Patch',
      bpm: 136,
      rootNote: 'F',
      scale: 'minor',
      swing: 0.08,
      autoSidechain: true,
    },
    transport: {
      playMode: 'loop',
      activeStageId: stages[0] ?? 'main',
      stageQuantize: 'bar',
      editQuantize: 'beat',
    },
    stageOrder: stages,
    nodes,
    edges,
  };
}

describe('scales module', () => {
  it('defines all 12 chromatic root notes and 4 scale interval sets', () => {
    expect(ROOT_NOTES).toEqual(['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']);
    expect(SCALE_INTERVALS.minor).toEqual([0, 2, 3, 5, 7, 8, 10]);
    expect(SCALE_INTERVALS.phrygian).toEqual([0, 1, 3, 5, 7, 8, 10]);
    expect(SCALE_INTERVALS.dorian).toEqual([0, 2, 3, 5, 7, 9, 10]);
    expect(SCALE_INTERVALS.harmonicMinor).toEqual([0, 2, 3, 5, 7, 8, 11]);
  });

  it('maps scale degrees to lowercase Strudel note strings with octave wrap and negative degrees', () => {
    expect(degreeToNote('F', 'minor', 0, 1)).toBe('f1');
    expect(degreeToNote('F', 'minor', 2, 1)).toBe('ab1');
    expect(degreeToNote('F', 'minor', 6, 1)).toBe('eb2');
    expect(degreeToNote('F', 'minor', 7, 1)).toBe('f2');
    expect(degreeToNote('F', 'minor', 9, 1)).toBe('ab2');
    expect(degreeToNote('C', 'minor', -1, 2)).toBe('bb1');
    expect(degreeToNote('C', 'minor', -7, 2)).toBe('c1');
    expect(degreeToNote('C', 'minor', -8, 2)).toBe('bb0');
    expect(degreeToNote('E', 'phrygian', 1, 2)).toBe('f2');
    expect(degreeToNote('D', 'dorian', 5, 2)).toBe('b2');
    expect(degreeToNote('A', 'harmonicMinor', 6, 2)).toBe('ab3');
  });

  it('converts Strudel note names to exact MIDI note numbers', () => {
    expect(noteNameToMidi('c4')).toBe(60);
    expect(noteNameToMidi('f1')).toBe(29);
    expect(noteNameToMidi('ab1')).toBe(32);
    expect(noteNameToMidi('f#2')).toBe(42);
    expect(noteNameToMidi('C#3')).toBe(49);
    expect(noteNameToMidi('bb0')).toBe(22);
    expect(() => noteNameToMidi('invalid')).toThrow();
  });

  it('generates 4-chord progressions locked to rootNote and scale', () => {
    const progressions = ['fm9_drone', 'dub_minor', 'berlin_tension', 'hypnotic_fifth'] as const;
    const scalePitchClasses = new Set(
      SCALE_INTERVALS.phrygian.map((interval) => (5 + interval) % 12), // F phrygian
    );

    for (const id of progressions) {
      const chords = chordProgressionNotes('F', 'phrygian', id, 3);
      expect(chords).toHaveLength(4);
      for (const chord of chords) {
        expect(chord.length).toBeGreaterThanOrEqual(3);
        expect(chord.length).toBeLessThanOrEqual(4);
        for (const note of chord) {
          const midi = noteNameToMidi(note);
          expect(scalePitchClasses.has(((midi % 12) + 12) % 12)).toBe(true);
        }
      }
    }
  });
});

describe('PatchDocument schema & validation', () => {
  it('exposes SOUND_TYPE_TO_ROLE and STAGE_RECOMMENDED_ROLES', () => {
    expect(SOUND_TYPE_TO_ROLE).toEqual({
      kick: 'pulse',
      hihat: 'top',
      snare: 'perc',
      acid303: 'bass',
      subBass: 'bass',
      darkPad: 'space',
    });
    expect(STAGE_RECOMMENDED_ROLES.build).toContain('tension');
    expect(STAGE_RECOMMENDED_ROLES.main).toContain('pulse');
    expect(STAGE_RECOMMENDED_ROLES.main).toContain('bass');
  });

  it('validates a complete PatchDocument v1 with all node types', () => {
    const doc = makeDoc(
      [
        makeKick(),
        makeHiHat(),
        makeSnare(),
        makeAcid(),
        makeSubBass(),
        makeDarkPad(),
        makeFilterFx(),
        makeFilterRiserFx(),
        makeRumbleFx(),
        makeTapeDelayFx(),
        makeHallSpaceFx(),
        makeDriveChopFx(),
        makeStage('build', 'build', 8),
        makeStage('main', 'main', 16),
        makeMaster(),
      ],
      [
        { id: 'e1', source: 'kick', target: 'main' },
        { id: 'e2', source: 'kick', target: 'fx_rumble' },
        { id: 'e3', source: 'fx_rumble', target: 'main' },
        { id: 'e4', source: 'fx_riser', target: 'build' },
      ],
      ['build', 'main'],
    );

    const res = validatePatchDocument(doc);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.doc.schemaVersion).toBe(1);
    }
  });

  it('rejects malformed, wrong-version, empty stageOrder, duplicate IDs, bad endpoints, and cyclic documents', () => {
    expect(validatePatchDocument(null).ok).toBe(false);
    expect(validatePatchDocument([]).ok).toBe(false);

    const base = makeDoc([makeKick(), makeStage('main', 'main'), makeMaster()], [
      { id: 'e1', source: 'kick', target: 'main' },
    ]);

    // Wrong schemaVersion
    expect(validatePatchDocument({ ...base, schemaVersion: 2 }).ok).toBe(false);

    // Invalid meta ranges
    expect(validatePatchDocument({ ...base, meta: { ...base.meta, bpm: 10 } }).ok).toBe(false);
    expect(validatePatchDocument({ ...base, meta: { ...base.meta, bpm: 999 } }).ok).toBe(false);
    expect(validatePatchDocument({ ...base, meta: { ...base.meta, swing: 1.5 } }).ok).toBe(false);
    expect(validatePatchDocument({ ...base, meta: { ...base.meta, name: '' } }).ok).toBe(false);

    // Empty stageOrder or referencing non-existent / non-stage node
    expect(validatePatchDocument({ ...base, stageOrder: [] }).ok).toBe(false);
    expect(validatePatchDocument({ ...base, stageOrder: ['missing_stage'] }).ok).toBe(false);
    expect(validatePatchDocument({ ...base, stageOrder: ['kick'] }).ok).toBe(false);

    // Duplicate node IDs
    expect(
      validatePatchDocument({
        ...base,
        nodes: [...base.nodes, makeKick('kick')],
      }).ok,
    ).toBe(false);

    // Missing edge endpoint or self-loop
    expect(
      validatePatchDocument({
        ...base,
        edges: [{ id: 'e1', source: 'kick', target: 'ghost' }],
      }).ok,
    ).toBe(false);
    expect(
      validatePatchDocument({
        ...base,
        edges: [{ id: 'e1', source: 'kick', target: 'kick' }],
      }).ok,
    ).toBe(false);

    // Cyclic FX graph
    const cyclicDoc = makeDoc(
      [makeKick(), makeFilterFx('fx1'), makeTapeDelayFx('fx2'), makeStage('main', 'main')],
      [
        { id: 'e1', source: 'kick', target: 'fx1' },
        { id: 'e2', source: 'fx1', target: 'fx2' },
        { id: 'e3', source: 'fx2', target: 'fx1' },
        { id: 'e4', source: 'fx2', target: 'main' },
      ],
    );
    expect(validatePatchDocument(cyclicDoc).ok).toBe(false);
  });
});

describe('canConnect edge guard', () => {
  const doc = makeDoc(
    [
      makeKick('kick'),
      makeHiHat('hihat'),
      makeFilterFx('fx1'),
      makeTapeDelayFx('fx2'),
      makeHallSpaceFx('fx3'),
      makeStage('build', 'build'),
      makeStage('main', 'main'),
      makeMaster('master'),
    ],
    [
      { id: 'e1', source: 'kick', target: 'fx1' },
      { id: 'e2', source: 'fx1', target: 'fx2' },
      { id: 'e3', source: 'fx2', target: 'fx3' },
      { id: 'e4', source: 'fx3', target: 'main' },
    ],
    ['build', 'main'],
  );

  it('allows valid connections: sound -> fx, sound -> stage, fx -> fx, fx -> stage', () => {
    expect(canConnect(doc, 'hihat', 'fx1').valid).toBe(true);
    expect(canConnect(doc, 'hihat', 'main').valid).toBe(true);
    expect(canConnect(doc, 'fx1', 'fx3').valid).toBe(true);
    expect(canConnect(doc, 'fx2', 'build').valid).toBe(true);
  });

  it('rejects invalid node roles, missing nodes, self-loops, and duplicate edges', () => {
    expect(canConnect(doc, 'fx1', 'kick').valid).toBe(false);
    expect(canConnect(doc, 'kick', 'hihat').valid).toBe(false);
    expect(canConnect(doc, 'main', 'fx1').valid).toBe(false);
    expect(canConnect(doc, 'main', 'build').valid).toBe(false);
    expect(canConnect(doc, 'master', 'main').valid).toBe(false);
    expect(canConnect(doc, 'main', 'master').valid).toBe(false);
    expect(canConnect(doc, 'fx1', 'master').valid).toBe(false);
    expect(canConnect(doc, 'kick', 'master').valid).toBe(false);
    expect(canConnect(doc, 'missing', 'main').valid).toBe(false);
    expect(canConnect(doc, 'fx1', 'fx1').valid).toBe(false);
    expect(canConnect(doc, 'kick', 'fx1').valid).toBe(false); // duplicate
  });

  it('rejects 2-node and 3-node directed FX cycles', () => {
    expect(canConnect(doc, 'fx2', 'fx1').valid).toBe(false);
    expect(canConnect(doc, 'fx3', 'fx1').valid).toBe(false);
  });
});

describe('analyzeTopology', () => {
  it('marks parallel Sound->Stage + Sound->HallSpace/TapeDelay/Rumble->Stage as AUTO SEND, but NOT inline or cross-stage branching', () => {
    const doc = makeDoc(
      [
        makeKick('kick'),
        makeAcid('acid'),
        makeSnare('snare'),
        makeRumbleFx('fx_rumble'),
        makeTapeDelayFx('fx_delay'),
        makeHallSpaceFx('fx_hall'),
        makeFilterFx('fx_filter'),
        makeFilterRiserFx('fx_riser', 0.5),
        makeStage('build', 'build'),
        makeStage('main', 'main'),
      ],
      [
        // Kick has parallel dry + rumble into main -> AUTO SEND
        { id: 'e1', source: 'kick', target: 'main' },
        { id: 'e2', source: 'kick', target: 'fx_rumble' },
        { id: 'e3', source: 'fx_rumble', target: 'main' },

        // Acid has direct to main AND Acid -> Filter -> TapeDelay -> main (TapeDelay is AUTO SEND, Filter is NOT)
        { id: 'e4', source: 'acid', target: 'main' },
        { id: 'e5', source: 'acid', target: 'fx_filter' },
        { id: 'e6', source: 'fx_filter', target: 'fx_delay' },
        { id: 'e7', source: 'fx_delay', target: 'main' },

        // Acid ALSO routes through HallSpace & FilterRiser into Build (no direct Acid -> Build -> NOT AUTO SEND)
        { id: 'e8', source: 'acid', target: 'fx_hall' },
        { id: 'e9', source: 'fx_hall', target: 'build' },
        { id: 'e10', source: 'acid', target: 'fx_riser' },
        { id: 'e11', source: 'fx_riser', target: 'build' },

        // Snare goes ONLY inline through HallSpace -> main (no direct Snare -> main -> NOT AUTO SEND on snare's path)
        { id: 'e12', source: 'snare', target: 'fx_hall' },
        { id: 'e13', source: 'fx_hall', target: 'main' },
      ],
      ['build', 'main'],
    );

    const analysis = analyzeTopology(doc);

    const mainPaths = analysis.pathsByStage.main;
    const kickRumblePath = mainPaths.find(
      (p) => p.soundNodeId === 'kick' && p.fxChainIds.includes('fx_rumble'),
    );
    expect(kickRumblePath).toBeDefined();
    expect(kickRumblePath!.autoSendFxIds.has('fx_rumble')).toBe(true);

    const acidSendPath = mainPaths.find(
      (p) => p.soundNodeId === 'acid' && p.fxChainIds.includes('fx_delay'),
    );
    expect(acidSendPath).toBeDefined();
    expect(acidSendPath!.fxChainIds).toEqual(['fx_filter', 'fx_delay']);
    expect(acidSendPath!.autoSendFxIds.has('fx_delay')).toBe(true);
    expect(acidSendPath!.autoSendFxIds.has('fx_filter')).toBe(false);

    const snareInlinePath = mainPaths.find(
      (p) => p.soundNodeId === 'snare' && p.fxChainIds.includes('fx_hall'),
    );
    expect(snareInlinePath).toBeDefined();
    expect(snareInlinePath!.autoSendFxIds.size).toBe(0);

    // Cross-stage branching: Acid -> main does NOT make Acid -> fx_hall -> build an AUTO SEND
    const buildPaths = analysis.pathsByStage.build;
    const acidHallBuild = buildPaths.find(
      (p) => p.soundNodeId === 'acid' && p.fxChainIds.includes('fx_hall'),
    );
    expect(acidHallBuild).toBeDefined();
    expect(acidHallBuild!.autoSendFxIds.size).toBe(0);

    const acidRiserBuild = buildPaths.find(
      (p) => p.soundNodeId === 'acid' && p.fxChainIds.includes('fx_riser'),
    );
    expect(acidRiserBuild).toBeDefined();
    expect(acidRiserBuild!.autoSendFxIds.size).toBe(0);
    // Inline riser with upstream sound is NOT standalone
    expect(analysis.standaloneFxByStage.build).toEqual([]);
  });

  it('detects multi-sound FX fan-in in sharedFxIds', () => {
    const doc = makeDoc(
      [
        makeKick('kick'),
        makeSnare('snare'),
        makeAcid('acid'),
        makeFilterFx('fx_filter'),
        makeHallSpaceFx('fx_hall'),
        makeTapeDelayFx('fx_delay'),
        makeStage('main', 'main'),
      ],
      [
        // Kick -> Filter -> HallSpace, and Snare -> HallSpace (2 distinct sounds reach fx_hall)
        { id: 'e1', source: 'kick', target: 'fx_filter' },
        { id: 'e2', source: 'fx_filter', target: 'fx_hall' },
        { id: 'e3', source: 'snare', target: 'fx_hall' },
        { id: 'e4', source: 'fx_hall', target: 'main' },
        // Acid hits fx_delay twice via two branches from same single sound -> NOT shared
        { id: 'e5', source: 'acid', target: 'fx_delay' },
        { id: 'e6', source: 'fx_delay', target: 'main' },
      ],
    );

    const analysis = analyzeTopology(doc);
    expect(analysis.sharedFxIds.has('fx_hall')).toBe(true);
    expect(analysis.sharedFxIds.has('fx_filter')).toBe(false);
    expect(analysis.sharedFxIds.has('fx_delay')).toBe(false);
  });

  it('handles standalone Filter Riser (noiseLift > 0) vs zero noiseLift', () => {
    const doc = makeDoc(
      [
        makeKick('kick'),
        makeFilterRiserFx('riser_active', 0.65),
        makeFilterRiserFx('riser_silent', 0),
        makeHallSpaceFx('fx_hall'),
        makeStage('build', 'build'),
        makeStage('break', 'break'),
      ],
      [
        { id: 'e1', source: 'kick', target: 'build' },
        { id: 'e2', source: 'riser_active', target: 'fx_hall' },
        { id: 'e3', source: 'fx_hall', target: 'build' },
        { id: 'e4', source: 'riser_silent', target: 'break' },
      ],
      ['build', 'break'],
    );

    const analysis = analyzeTopology(doc);
    expect(analysis.standaloneFxByStage.build).toEqual(['riser_active']);
    expect(analysis.standaloneFxByStage.break).toEqual([]);

    const riserPath = analysis.pathsByStage.build.find((p) => p.soundNodeId === null);
    expect(riserPath).toBeDefined();
    expect(riserPath!.fxChainIds).toEqual(['riser_active', 'fx_hall']);
    expect(riserPath!.autoSendFxIds.size).toBe(0);

    expect(analysis.stageRoles.build.has('pulse')).toBe(true);
    expect(analysis.stageRoles.build.has('tension')).toBe(true);
    expect(analysis.stageRoles.break.has('tension')).toBe(false);
  });

  it('keeps cables for muted/non-solo sounds while computing stageEnergy and stageRoles from active unmuted sounds', () => {
    const doc = makeDoc(
      [
        makeKick('kick', { muted: false, solo: false }),
        makeHiHat('hihat', { muted: true, solo: false }),
        makeSnare('snare', { muted: false, solo: false }),
        makeAcid('acid', { muted: false, solo: false }),
        makeDarkPad('pad', { muted: false, solo: false }),
        makeFilterRiserFx('riser', 0.8),
        makeStage('intro', 'intro'),
        makeStage('main', 'main'),
        makeStage('empty', 'outro'),
      ],
      [
        { id: 'e1', source: 'kick', target: 'intro' },
        { id: 'e2', source: 'kick', target: 'main' },
        { id: 'e3', source: 'hihat', target: 'main' },
        { id: 'e4', source: 'snare', target: 'main' },
        { id: 'e5', source: 'acid', target: 'main' },
        { id: 'e6', source: 'pad', target: 'main' },
        { id: 'e7', source: 'riser', target: 'intro' },
      ],
      ['intro', 'main', 'empty'],
    );

    const analysis = analyzeTopology(doc);

    // Muted hihat still shows topological path & active cable on main
    expect(analysis.pathsByStage.main.some((p) => p.soundNodeId === 'hihat')).toBe(true);
    expect(analysis.activeNodeIdsForStage('main').has('hihat')).toBe(true);
    expect(analysis.activeEdgeIdsForStage('main').has('e3')).toBe(true);
    expect(analysis.activeEdgeIdsForStage('main').has('e1')).toBe(false); // intro edge excluded

    // Roles on main exclude muted hihat ('top')
    expect(analysis.stageRoles.main.has('top')).toBe(false);
    expect(analysis.stageRoles.main.has('pulse')).toBe(true);
    expect(analysis.stageRoles.main.has('perc')).toBe(true);
    expect(analysis.stageRoles.main.has('bass')).toBe(true);
    expect(analysis.stageRoles.main.has('space')).toBe(true);

    // Empty stage has energy 0; intro has pulse + tension (2); main has 4 active roles (4)
    expect(analysis.stageEnergy.empty).toBe(0);
    expect(analysis.stageEnergy.intro).toBe(2);
    expect(analysis.stageEnergy.main).toBe(4);

    // Now enable solo on kick only
    const soloDoc = {
      ...doc,
      nodes: doc.nodes.map((n) => (n.id === 'kick' ? { ...n, solo: true } : n)),
    };
    const soloAnalysis = analyzeTopology(soloDoc);
    // Topological paths & cables remain intact
    expect(soloAnalysis.pathsByStage.main.some((p) => p.soundNodeId === 'acid')).toBe(true);
    expect(soloAnalysis.activeNodeIdsForStage('main').has('acid')).toBe(true);
    // Only soloed unmuted sound role ('pulse') is active on main
    expect(Array.from(soloAnalysis.stageRoles.main)).toEqual(['pulse']);
    expect(soloAnalysis.stageEnergy.main).toBe(1);
  });

  it('guards against cycles in malformed graphs without infinite loops', () => {
    const cyclicDoc = makeDoc(
      [makeKick('kick'), makeFilterFx('fx1'), makeTapeDelayFx('fx2'), makeStage('main', 'main')],
      [
        { id: 'e1', source: 'kick', target: 'fx1' },
        { id: 'e2', source: 'fx1', target: 'fx2' },
        { id: 'e3', source: 'fx2', target: 'fx1' },
        { id: 'e4', source: 'fx2', target: 'main' },
      ],
    );

    const analysis = analyzeTopology(cyclicDoc);
    expect(analysis.pathsByStage.main.length).toBeGreaterThanOrEqual(1);
    expect(analysis.activeNodeIdsForStage('main').has('kick')).toBe(true);
  });
});
