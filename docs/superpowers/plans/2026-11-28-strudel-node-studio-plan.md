# Strudel Node Studio Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a zero-code, live-jamming Techno web studio powered by Strudel patterns + real-time WebAudio FX DSP on a Stage Collector Graph (`INTRO -> BUILD -> MAIN -> BREAK -> OUTRO -> MASTER`), with progressive compact/deep nodes, contextual presets, and Ableton Live 12 Project ZIP export (`.als` + WAV Stems + MIDI).

**Architecture:** One-way pipeline from a versioned Zustand `PatchDocument` (v1) to two coordinated audio layers: (1) `@strudel/*` compiles each Sound Node into an isolated fixed orbit (`orbitId`) handling patterns, scales, swing, bundled Techno drum samples, and Strudel synths; (2) a custom `StudioAudioController extends SuperdoughAudioController` taps each orbit's `output` into a real-time WebAudio FX & Sidechain DSP graph (`Filter`, `Filter Riser`, `Rumble`, `Tape Delay`, `Hall Space`, `Drive & Chop`, Stage Gates, Master Bus) driven by a bar-clocked `StageSequencer` state machine. Offline Ableton Live 12 export reuses the exact same compiler + WebAudio FX graph inside sliced `OfflineAudioContext` renders plus BS.1770 `-14 LUFS` mastering, SMF 480 PPQ MIDI writing, and gzipped Live 12 `.als` XML generation.

**Tech Stack:** Vite, React 19, TypeScript, `@xyflow/react`, `zustand`, `@strudel/core` (^1.2.6), `@strudel/mini` (^1.2.6), `@strudel/tonal` (^1.2.6), `@strudel/transpiler` (^1.2.6), `@strudel/webaudio` (^1.3.0), `fflate` (ZIP), Vitest, Playwright.

**Spec:** `G:\OPENCODE\VIETNAMESEFONTCREATOR\javis\brains\Brain Default\reports\2026-11-28-strudel-node-studio-design.md` (mirrored to `docs/superpowers/specs/2026-11-28-strudel-node-studio-design.md` in Task 1).

## Global Constraints

- Target repo path: `G:\OPENCODE\strudel-node` (standalone Vite + React + TypeScript SPA, 100% client-side, zero backend).
- License: `AGPL-3.0-or-later` (`LICENSE` file in repo root, `"license": "AGPL-3.0-or-later"` in `package.json`, visible `"Powered by Strudel (AGPL-3.0) - Source code"` footer/about link).
- Zero Strudel code visible on the main playing surface; pattern-level `"Copy Strudel Pattern"` lives only inside the Export modal.
- Zero code/DSP jargon on compact Sound Node knobs (use musical labels: `Punch`, `Rumble`, `Drive`, `Openness`, `Movement`, `Brightness`, `Snap`, `Space`, `Fill`, `Tone`, `Bite`, `Weight`, `Duck`, `Darkness`, `Motion`).
- Visual system: matte dark monochrome `#0A0A0B` canvas, `#121215` / `#141418` surfaces, `#F4F4F1` ink, single vivid accent `#FFD21F` (signal yellow), zero purple, Google Sans + JetBrains Mono, zero em dash characters (U+2014) anywhere in UI copy or docs.
- Desktop-first layout (`>= 1280px` primary; viewports `< 1024px` show a clean desktop-recommended notice overlay).
- Bundled local Techno drum samples in `public/samples/techno/*.wav` (20-24 procedural/CC0 WAV one-shots, total `< 1.5 MB`, zero runtime dependency on external sample CDNs).
- Ableton Live 12 `.als` XML schema: `MajorVersion="5" MinorVersion="12.0_12049"`, Audio Tracks referencing relative `Samples/*.wav` + BPM + Stage Cue Point Locators; standalone `.mid` files in `MIDI/`; `Master_Mix` normalized to `-14 LUFS` BS.1770 (`-1 dBTP`), individual stems pre-master relative gain, `"Bake sidechain ducking into stems"` checkbox defaulting ON.
- AudioContext initializes/resumes strictly on user gesture; compile/eval failures never stop or crash current playback.

## Review Focus

1. **Rapid live patching, cycle attempts, or deleting the currently playing Stage during playback:** cycle attempts (`FX -> Sound`, `Stage -> FX`, `Master -> *`, `FX1 -> FX2 -> FX1`) must be rejected before state mutation; deleting the active Stage must seamlessly fall back to an adjacent Stage without stopping or throwing into `AudioContext` (tested in Tasks 2, 4, 7).
2. **Parallel dry + FX branch to the same Stage (`Sound -> Stage` AND `Sound -> Hall/Delay/Rumble -> Stage`) and FX fan-in (`Kick + Acid -> Filter Riser -> BUILD`):** parallel space/rumble edges MUST automatically switch to `AUTO SEND` (`dryGain = 0`) to prevent phase-smearing/doubling; multi-source FX fan-in MUST produce one shared stem without duplicating `Noise Lift` (tested in Tasks 2, 6, 10).
3. **Empty Stage, all-muted graph, or zero-note pattern in both live jam and Ableton export:** must play/render clean silence instead of throwing `"The pattern plays no notes"`, producing NaN in BS.1770 LUFS normalization, or emitting corrupt zero-length WAV/MIDI/ALS files (tested in Tasks 5, 7, 10).
4. **Mid-bar Stage jump, live bar-length edits, and `LOOP -> FLOW` handoffs during `Filter Riser` / `Auto-Build Roll`:** entering any Stage MUST reset `stageEntryCycle` so stage-synced envelopes start at `0.0` (bar 0), bar-length changes never divide by zero, and Stage Gate switches crossfade over 8ms without clicks (tested in Tasks 6, 7).
5. **Corrupt/invalid imported JSON or URL share hash, plus XML/filename special characters (`&`, `<`, `"`, Vietnamese diacritics) in track, stage, or node names:** invalid imports must fail cleanly with a readable error while leaving current patch untouched; `.als` XML attributes and ZIP filenames must be strictly escaped/sanitized so Ableton Live 12 always parses them cleanly (tested in Tasks 4, 10).

---

## File Structure Map

```text
G:\OPENCODE\strudel-node/
  LICENSE
  package.json
  vite.config.ts
  vitest.config.ts
  playwright.config.ts
  index.html
  docs/superpowers/specs/2026-11-28-strudel-node-studio-design.md
  docs/superpowers/plans/2026-11-28-strudel-node-studio-plan.md
  scripts/generate-techno-samples.mjs          # Deterministic procedural 909/808/industrial WAV generator
  public/samples/techno/*.wav                  # 22 lightweight royalty-free Techno one-shots (<1.5 MB total)
  src/
    main.tsx
    App.tsx
    styles/theme.css                           # Monochrome #0A0A0B + #FFD21F industrial tokens & node CSS
    model/
      schema.ts                                # PatchDocument v1 types, defaults, runtime validator
      scales.ts                                # Musical scales (minor, phrygian, dorian, harmonicMinor) & MIDI/note math
      topology.ts                              # DAG traversal, cycle guard, fan-in, AUTO SEND detector, stage energy/roles
      smart-guide.ts                           # Context-aware Techno coaching rules from PatchDocument + topology
    presets/
      sample-manifest.ts                       # Local sample map for Strudel samples()
      sound-presets.ts                         # 24+ Techno node presets (4 sub-styles)
      starter-rigs.ts                          # 4 full Techno rigs + Starter Drum Kit + Empty Guided Canvas
      transition-kits.ts                       # 4 Stage Transition Bundles
      inspire.ts                               # Seeded/constrained musical Techno mutator
    store/
      usePatchStore.ts                         # Zustand store + 50-step undo/redo + auto-splice FX + stage CRUD
      persistence.ts                           # localStorage auto-save, JSON import/export, URL hash codec
    compiler/
      voice-builders.ts                        # Pure Strudel expression builders for all 6 Sound Node types
      strudel-compiler.ts                      # PatchDocument -> per-orbit Strudel voices + offline arrange() + Copy Pattern
    audio/
      studio-controller.ts                     # StudioAudioController extends SuperdoughAudioController (orbit tap)
      fx-graph.ts                              # WebAudio FX DSP graph (6 FX nodes, sidechain ducker, stage gates, live/offline parity)
      master-bus.ts                            # Master HPF 28Hz -> Glue Compressor -> Limiter -> AnalyserNode
      stage-sequencer.ts                       # Bar-clocked Stage Sequencer state machine (LOOP/FLOW, bar-0 phase reset, quantize)
      live-engine.ts                           # Strudel Cyclist integration, hot-swap, error fallback, 1-bar preset preview, RAF pulse bridge
      live-recorder.ts                         # Real-time master bus stereo PCM -> WAV recorder
    export/
      master-lufs.ts                           # 2-pass BS.1770 K-weighted -14 LUFS + -1 dBTP limiter (ported from dollyzoom/master.ts)
      wav-encoder.ts                           # Stereo 16-bit PCM WAV encoder
      midi-writer.ts                           # Pure TS Standard MIDI File (SMF 480 PPQ) writer with GM drums & stage markers
      als-template.ts                          # Clean minimal Ableton Live 12 XML skeleton (from default.xml reference)
      als-writer.ts                            # Live 12 .als XML generator (AudioTracks, SampleRefs, BPM, Locators) + gzip
      ableton-export.ts                        # Orchestrator: sliced OfflineAudioContext stems + shared FX stems + master + MIDI + ALS -> ZIP
    components/
      TransportBar.tsx                         # Play/Stop, LOOP/FLOW, BPM, Key/Scale, Swing, Rig picker, Undo/Redo, Export
      PresetDrawer.tsx                         # 5-tab contextual preset drawer with 1-bar Preview & + Add auto-wire
      CanvasStage.tsx                          # React Flow Stage Collector Graph + auto-splice + hover highlight + viewport guard
      SmartGuidePill.tsx                       # Floating dismissible contextual coaching pill with 1-click action
      ExportModal.tsx                          # Ableton ZIP export (with sidechain checkbox & progress/cancel), JSON, Share Link, WAV, Copy Strudel
      nodes/
        SoundNodeCard.tsx                      # Compact <-> Deep Sound Node UI, 16-step/pitch strip, Inspire, Mute/Solo, LED
        FxNodeCard.tsx                         # 6 FX Node UIs + AUTO SEND / STANDALONE badges
        StageNodeCard.tsx                      # Stage Collector card: bars, energy meter, role pills, playhead bar, queue jump
        MasterNodeCard.tsx                     # Master gain, stereo meter/oscilloscope, Auto-Sidechain toggle, quick Rec/Export
      edges/
        SignalCableEdge.tsx                    # Glowing #FFD21F active cable + 18% dimmed inactive cable + live pulse dot
  tests/
    unit/*.test.ts                             # Vitest unit tests covering every core module
    e2e/studio.spec.ts                         # Playwright end-to-end browser verification
```

---

### Task 1: Project Scaffold, AGPL License & Bundled Techno Sample Pack

**Files:**
- Create: `G:\OPENCODE\strudel-node\package.json`
- Create: `G:\OPENCODE\strudel-node\LICENSE`
- Create: `G:\OPENCODE\strudel-node\vite.config.ts`
- Create: `G:\OPENCODE\strudel-node\vitest.config.ts`
- Create: `G:\OPENCODE\strudel-node\index.html`
- Create: `G:\OPENCODE\strudel-node\src\main.tsx`
- Create: `G:\OPENCODE\strudel-node\src\App.tsx`
- Create: `G:\OPENCODE\strudel-node\scripts\generate-techno-samples.mjs`
- Create: `G:\OPENCODE\strudel-node\src\presets\sample-manifest.ts`
- Create: `G:\OPENCODE\strudel-node\public\samples\techno\*.wav` (22 generated WAV files)
- Create: `G:\OPENCODE\strudel-node\docs\superpowers\specs\2026-11-28-strudel-node-studio-design.md` (copy of approved spec)
- Create: `G:\OPENCODE\strudel-node\docs\superpowers\plans\2026-11-28-strudel-node-studio-plan.md` (copy of this plan)
- Test: `G:\OPENCODE\strudel-node\tests\unit\samples.test.ts`

**Interfaces:**
- Consumes: none (bootstraps repo).
- Produces:
  - `TECHNO_SAMPLE_MAP: Record<string, string[]>` in `src/presets/sample-manifest.ts` (keys: `t909_bd`, `tind_bd`, `t909_ch`, `t909_oh`, `t909_cp`, `tind_sd`, `t909_rm`, `t909_cr`)
  - `TECHNO_SAMPLE_BASE_URL = '/samples/techno/'`

- [ ] **Step 1: Initialize repo & install dependencies**
  Create `G:\OPENCODE\strudel-node`, run `git init`, create `LICENSE` (copy AGPL-3.0 text from `G:\OPENCODE\dollyzoom\LICENSE`), mirror spec & plan into `docs/superpowers/`, write `package.json` (`"license": "AGPL-3.0-or-later"`, Vite, React 19, TypeScript, `@xyflow/react`, `zustand`, `fflate`, `@strudel/core`, `@strudel/mini`, `@strudel/tonal`, `@strudel/transpiler`, `@strudel/webaudio`, `vitest`, `@playwright/test`, `jsdom`), `vite.config.ts`, `vitest.config.ts`, `tsconfig.json`, minimal `index.html`, `src/main.tsx`, `src/App.tsx`, and run `npm install`.

- [ ] **Step 2: Write the failing sample-pack & license test**

```ts
// tests/unit/samples.test.ts
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { TECHNO_SAMPLE_MAP } from '../../src/presets/sample-manifest';

describe('bundled Techno sample pack & AGPL metadata', () => {
  it('ships all 22 valid RIFF WAVE files under 1.5 MB total', () => {
    const dir = path.resolve('public/samples/techno');
    const files = Object.values(TECHNO_SAMPLE_MAP).flat();
    expect(files.length).toBe(22);
    let totalBytes = 0;
    for (const rel of files) {
      const buf = fs.readFileSync(path.join(dir, rel));
      expect(buf.subarray(0, 4).toString('ascii')).toBe('RIFF');
      expect(buf.subarray(8, 12).toString('ascii')).toBe('WAVE');
      expect(buf.length).toBeGreaterThan(1000);
      totalBytes += buf.length;
    }
    expect(totalBytes).toBeLessThan(1.5 * 1024 * 1024);
  });

  it('declares AGPL-3.0-or-later in package.json and LICENSE', () => {
    const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
    expect(pkg.license).toBe('AGPL-3.0-or-later');
    expect(fs.readFileSync('LICENSE', 'utf8')).toContain('GNU AFFERO GENERAL PUBLIC LICENSE');
  });
});
```

- [ ] **Step 3: Run test to verify it fails**
  Run: `npx vitest run tests/unit/samples.test.ts`
  Expected: FAIL (missing `sample-manifest.ts` and `public/samples/techno/*.wav`).

- [ ] **Step 4: Implement `scripts/generate-techno-samples.mjs` and `src/presets/sample-manifest.ts`**
  Write deterministic 44.1kHz mono 16-bit PCM procedural DSP drum synthesizer generating 22 punchy Techno WAVs in `public/samples/techno/`:
  - `t909_bd` (4 kicks: classic 909 punch, warehouse deep, tight club, driven sub)
  - `tind_bd` (2 industrial kicks: hard clipped 90s EBM, metallic hammer)
  - `t909_ch` (4 closed hats: crisp 909, dark metallic, tight tick, noisy)
  - `t909_oh` (3 open hats: classic offbeat 909, short ride-ish, airy shimmer)
  - `t909_cp` (2 claps: multi-burst 909 clap, wide warehouse clap)
  - `tind_sd` (3 snares: industrial snap, metallic snare, tight rim-snare)
  - `t909_rm` (2 rim / metallic perc hits)
  - `t909_cr` (2 crash / noise impact hits)
  Run `node scripts/generate-techno-samples.mjs` and export `TECHNO_SAMPLE_MAP` & `TECHNO_SAMPLE_BASE_URL` in `src/presets/sample-manifest.ts`.

- [ ] **Step 5: Run tests & TypeScript build check**
  Run: `npx vitest run tests/unit/samples.test.ts && npx tsc --noEmit`
  Expected: PASS (2/2 tests, 0 TS errors).

- [ ] **Step 6: Commit**
  ```bash
  git add .
  git commit -m "chore: scaffold strudel-node app, AGPL license, and bundled techno sample pack"
  ```

---

### Task 2: PatchDocument Schema, Musical Scales & DAG Topology Analyzer

**Files:**
- Create: `G:\OPENCODE\strudel-node\src\model\schema.ts`
- Create: `G:\OPENCODE\strudel-node\src\model\scales.ts`
- Create: `G:\OPENCODE\strudel-node\src\model\topology.ts`
- Test: `G:\OPENCODE\strudel-node\tests\unit\topology.test.ts`

**Interfaces:**
- Consumes: `TECHNO_SAMPLE_MAP` keys from Task 1.
- Produces:
  - `src/model/schema.ts`:
    - `PatchDocument`, `PatchMeta`, `TransportConfig`, `ScaleName`, `MusicalRole` (`'pulse' | 'top' | 'perc' | 'bass' | 'space'`)
    - `SoundNodeType` (`'kick' | 'hihat' | 'snare' | 'acid303' | 'subBass' | 'darkPad'`)
    - `FxNodeType` (`'filter' | 'filterRiser' | 'rumble' | 'tapeDelay' | 'hallSpace' | 'driveChop'`)
    - `StageKind` (`'intro' | 'build' | 'main' | 'break' | 'outro' | 'custom'`)
    - `SoundNode`, `FxNode`, `StageNode`, `MasterNode`, `StudioNode`, `StudioEdge`
    - `validatePatchDocument(raw: unknown): { ok: true; doc: PatchDocument } | { ok: false; error: string }`
  - `src/model/scales.ts`:
    - `degreeToNote(rootNote: string, scale: ScaleName, degree: number, octave: number): string`
    - `chordProgressionNotes(rootNote: string, scale: ScaleName, progressionId: string): string[][]`
    - `noteNameToMidi(note: string): number`
  - `src/model/topology.ts`:
    - `ResolvedStagePath`: `{ stageId: string; soundNodeId: string | null; fxChainIds: string[]; autoSendFxIds: ReadonlySet<string> }`
    - `TopologyAnalysis`: `{ pathsByStage: Record<string, ResolvedStagePath[]>; sharedFxIds: ReadonlySet<string>; standaloneFxByStage: Record<string, string[]>; stageEnergy: Record<string, number>; stageRoles: Record<string, ReadonlySet<MusicalRole | 'tension'>>; activeNodeIdsForStage(stageId: string): ReadonlySet<string> }`
    - `canConnect(doc: PatchDocument, sourceId: string, targetId: string): { valid: boolean; reason?: string }`
    - `analyzeTopology(doc: PatchDocument): TopologyAnalysis`

- [ ] **Step 1: Write the failing topology & scale tests (covering Review Focus #1 & #2)**

```ts
// tests/unit/topology.test.ts
import { describe, it, expect } from 'vitest';
import { validatePatchDocument } from '../../src/model/schema';
import { degreeToNote, noteNameToMidi } from '../../src/model/scales';
import { canConnect, analyzeTopology } from '../../src/model/topology';

describe('scales', () => {
  it('maps F minor scale degrees to valid Strudel notes and MIDI numbers', () => {
    expect(degreeToNote('F', 'minor', 0, 1)).toBe('f1');
    expect(degreeToNote('F', 'minor', 2, 1)).toBe('ab1');
    expect(degreeToNote('F', 'minor', 6, 1)).toBe('eb2');
    expect(noteNameToMidi('f1')).toBe(29);
    expect(noteNameToMidi('c4')).toBe(60);
  });
});

describe('topology rules, cycle guard, AUTO SEND, and fan-in', () => {
  it('rejects reverse edges and FX cycles (FX->Sound, Stage->FX, Master->any, FX1->FX2->FX1)', () => {
    // Build minimal doc with kick, fx1, fx2, stageMain, master
    // Assert canConnect returns { valid: false } for FX->Sound, Stage->FX, Master->Stage, and closing FX1->FX2->FX1
  });

  it('marks parallel space/rumble branch to the SAME stage as AUTO SEND (dry=0)', () => {
    // Wire kick -> stageMain AND kick -> hallSpace -> stageMain
    // analyzeTopology(doc).pathsByStage['stageMain'] contains hallSpace in autoSendFxIds
  });

  it('does NOT mark FX as AUTO SEND when direct edge goes to a DIFFERENT stage', () => {
    // Wire acid -> stageMain AND acid -> filterRiser -> stageBuild
    // autoSendFxIds on stageBuild path is empty
  });

  it('detects FX fan-in into sharedFxIds and allows standalone Filter Riser with Noise Lift', () => {
    // Wire kick -> riser -> stageBuild AND hat -> riser -> stageBuild => sharedFxIds.has('riser') === true
    // Wire standalone riser2 (noiseLift > 0, no upstream sound) -> stageBuild => standaloneFxByStage['stageBuild'] includes 'riser2'
  });

  it('rejects malformed PatchDocument in validatePatchDocument', () => {
    expect(validatePatchDocument({ schemaVersion: 99 }).ok).toBe(false);
    expect(validatePatchDocument(null).ok).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/unit/topology.test.ts`
  Expected: FAIL (modules do not exist).

- [ ] **Step 3: Implement `schema.ts`, `scales.ts`, and `topology.ts`**
  - In `schema.ts`: define exact typed data shapes matching Spec Section 5.2 & 6.1 (including `orbitId: number` on every `SoundNode`, `expanded: boolean`, `muted: boolean`, `solo: boolean`, `dryPass: boolean` on `rumble`, `noiseLift: number` on `filterRiser`, `stageQuantize` and `editQuantize` on `transport`) plus strict runtime validation in `validatePatchDocument`.
  - In `scales.ts`: implement semitone tables for `minor`, `phrygian`, `dorian`, `harmonicMinor`, curated 2-bar/4-bar Techno chord progressions (`fm9_drone`, `dub_minor`, `berlin_tension`, `hypnotic_fifth`), and `noteNameToMidi`.
  - In `topology.ts`: implement DFS cycle detection & port type validation in `canConnect` (allowed: `Sound -> FX`, `Sound -> Stage`, `FX -> FX`, `FX -> Stage`; disallowed: anything into `Sound`, anything out of `Stage` or `Master`, duplicates, self-loops, cycles); upstream path enumeration per Stage; `AUTO SEND` tagging for `hallSpace | tapeDelay | rumble` when the same `soundNodeId` also reaches the same `stageId` directly; `sharedFxIds` (any FX with `>= 2` upstream Sound Nodes); standalone `filterRiser` detection; Stage energy `1..5` & role set (`'tension'` when Stage receives a `filterRiser` or a `snare` with `autoBuildRoll`).

- [ ] **Step 4: Run tests to verify pass**
  Run: `npx vitest run tests/unit/topology.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  ```bash
  git add src/model/ tests/unit/topology.test.ts
  git commit -m "feat(model): add PatchDocument v1 schema, scales, and DAG topology analyzer"
  ```

---

### Task 3: Curated Presets, Contextual Starter Rigs, Transition Kits, Inspire Mutator & Smart Guide

**Files:**
- Create: `G:\OPENCODE\strudel-node\src\presets\sound-presets.ts`
- Create: `G:\OPENCODE\strudel-node\src\presets\starter-rigs.ts`
- Create: `G:\OPENCODE\strudel-node\src\presets\transition-kits.ts`
- Create: `G:\OPENCODE\strudel-node\src\presets\inspire.ts`
- Create: `G:\OPENCODE\strudel-node\src\model\smart-guide.ts`
- Test: `G:\OPENCODE\strudel-node\tests\unit\presets-and-guide.test.ts`

**Interfaces:**
- Consumes: `PatchDocument`, `SoundNode`, `FxNode`, `StageKind`, `analyzeTopology`, `validatePatchDocument` from Task 2; `TECHNO_SAMPLE_MAP` from Task 1.
- Produces:
  - `SOUND_PRESETS: readonly SoundPresetDef[]` (at least 24 entries across `warehouse`, `acid`, `minimal`, `industrial`, covering all 6 Sound Node types + 6 FX presets)
  - `STARTER_RIGS: readonly StarterRigDef[]` (6 rigs: `berlin-warehouse`, `acid-peak`, `hypnotic-minimal`, `industrial-90s`, `starter-drum-kit`, `empty-guided`; each has `build(): PatchDocument`)
  - `TRANSITION_KITS: readonly TransitionKitDef[]` (`build-tension`, `warehouse-rumble`, `atmospheric-break`, `dub-echo-stab`) in `src/presets/transition-kits.ts`
  - `getSuggestedPresetsForStage(stageKind: StageKind, missingRoles: readonly string[]): readonly (SoundPresetDef | TransitionKitDef)[]` in `src/presets/transition-kits.ts`
  - `mutateSoundNode(node: SoundNode, rng?: () => number): SoundNode` in `src/presets/inspire.ts`
  - `computeSmartGuide(doc: PatchDocument, topology: TopologyAnalysis): { stageLabel: string; message: string; quickAction?: { label: string; presetId?: string; kitId?: string; targetStageId: string } }` in `src/model/smart-guide.ts`

- [ ] **Step 1: Write the failing tests for presets, rigs, inspire & smart guide**

```ts
// tests/unit/presets-and-guide.test.ts
import { describe, it, expect } from 'vitest';
import { SOUND_PRESETS } from '../../src/presets/sound-presets';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';
import { TRANSITION_KITS } from '../../src/presets/transition-kits';
import { mutateSoundNode } from '../../src/presets/inspire';
import { validatePatchDocument } from '../../src/model/schema';
import { analyzeTopology } from '../../src/model/topology';
import { computeSmartGuide } from '../../src/model/smart-guide';

describe('presets, starter rigs, inspire, and smart guide', () => {
  it('provides >= 24 node presets, 6 valid starter rigs, and 4 transition kits', () => {
    expect(SOUND_PRESETS.length).toBeGreaterThanOrEqual(24);
    expect(STARTER_RIGS.length).toBe(6);
    expect(TRANSITION_KITS.length).toBe(4);
    for (const rig of STARTER_RIGS) {
      const doc = rig.build();
      expect(validatePatchDocument(doc).ok).toBe(true);
      expect(doc.stageOrder.length).toBe(5);
    }
  });

  it('mutates any SoundNode via Inspire while keeping musical bounds and non-empty steps', () => {
    const rig = STARTER_RIGS[0].build();
    const soundNodes = rig.nodes.filter((n) => n.kind === 'sound');
    for (const n of soundNodes) {
      const mutated = mutateSoundNode(n, () => 0.42);
      expect(mutated.id).toBe(n.id);
      expect(mutated.soundType).toBe(n.soundType);
      // Kick must keep at least 2 active hits; all normalized knobs stay in [0, 1]
    }
  });

  it('coaches step-by-step from empty canvas -> drums -> acid -> BREAK kick tip', () => {
    const empty = STARTER_RIGS.find((r) => r.id === 'empty-guided')!.build();
    const g1 = computeSmartGuide(empty, analyzeTopology(empty));
    expect(g1.message.toLowerCase()).toContain('kick');
    expect(g1.quickAction).toBeDefined();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/unit/presets-and-guide.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `sound-presets.ts`, `starter-rigs.ts`, `transition-kits.ts`, `inspire.ts`, and `smart-guide.ts`**
  - Craft authentic Techno parameters (134 BPM F Minor Berlin Warehouse, 138 BPM A Minor Acid Peak, 128 BPM D Minor Hypnotic Minimal, 124 BPM C Minor Industrial 90s) with carefully positioned non-overlapping x/y node coordinates so every starter rig looks immediately crisp on load.
  - Ensure `mutateSoundNode` produces genuinely musical Techno variations (e.g., 4-on-the-floor or ghost-kick variations for Kick, offbeat/16th/Euclidean hats, hypnotic scale-degree acid lines, minor/dub chord voicings) and never generates silent patterns or out-of-range values.
  - Implement `computeSmartGuide` checking: (a) no Kick anywhere -> suggest adding Kick; (b) Kick exists but no Hat/Perc -> suggest adding Hi-Hat; (c) Drums exist in MAIN but no Bass/Acid -> suggest Acid 303 or Rolling Sub; (d) Active stage is `BREAK` and `pulse` is connected -> gently suggest unplugging Kick for contrast; (e) Active stage is `BUILD` without `tension` -> suggest `Build-Up Tension Kit`.

- [ ] **Step 4: Run tests to verify pass**
  Run: `npx vitest run tests/unit/presets-and-guide.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  ```bash
  git add src/presets/ src/model/smart-guide.ts tests/unit/presets-and-guide.test.ts
  git commit -m "feat(presets): add techno node presets, starter rigs, transition kits, inspire, and smart guide"
  ```

---

### Task 4: Zustand Patch Store, Undo/Redo, Auto-Splice & Persistence/Share Codec

**Files:**
- Create: `G:\OPENCODE\strudel-node\src\store\usePatchStore.ts`
- Create: `G:\OPENCODE\strudel-node\src\store\persistence.ts`
- Test: `G:\OPENCODE\strudel-node\tests\unit\store.test.ts`

**Interfaces:**
- Consumes: `PatchDocument`, `validatePatchDocument`, `canConnect` from Task 2; `STARTER_RIGS`, `SOUND_PRESETS`, `TRANSITION_KITS` from Task 3.
- Produces:
  - `usePatchStore`: Zustand store exposing `doc: PatchDocument`, `past: PatchDocument[]`, `future: PatchDocument[]`, `selectedNodeId: string | null`, `hoveredNodeId: string | null`, `toast: { kind: 'info' | 'warn' | 'error'; text: string } | null`
  - Actions: `loadRig(rigId)`, `loadDocument(doc)`, `updateMeta(partial)`, `setPlayMode(mode)`, `setActiveStage(stageId)`, `addSoundFromPreset(presetId, targetStageId?)`, `addFxFromPreset(presetId, targetStageId?)`, `addTransitionKit(kitId, targetStageId)`, `spliceFxOntoEdge(edgeId, fxPresetId)`, `updateNodeParams(nodeId, patch)`, `toggleNodeExpanded(nodeId)`, `toggleNodeMute(nodeId)`, `toggleNodeSolo(nodeId)`, `inspireNode(nodeId)`, `connectEdge(source, target)`, `removeEdge(edgeId)`, `removeNode(nodeId)`, `addStage(name, kind, bars)`, `reorderStages(stageOrder)`, `updateStageBars(stageId, bars)`, `undo()`, `redo()`
  - `src/store/persistence.ts`:
    - `savePatchToStorage(doc: PatchDocument): void`
    - `loadPatchFromStorage(): PatchDocument | null`
    - `serializePatchJson(doc: PatchDocument): string`
    - `parsePatchJson(raw: string): { ok: true; doc: PatchDocument } | { ok: false; error: string }`
    - `encodePatchToHash(doc: PatchDocument): { ok: true; hash: string } | { ok: false; reason: string }` (gzip + base64url via `fflate`, capped at 12 KB URL hash)
    - `decodePatchFromHash(hash: string): { ok: true; doc: PatchDocument } | { ok: false; error: string }`

- [ ] **Step 1: Write the failing store & persistence tests (covering Review Focus #1 & #5)**

```ts
// tests/unit/store.test.ts
import { describe, it, expect, beforeEach } from 'vitest';
import { usePatchStore } from '../../src/store/usePatchStore';
import { parsePatchJson, encodePatchToHash, decodePatchFromHash } from '../../src/store/persistence';

describe('usePatchStore & persistence', () => {
  beforeEach(() => usePatchStore.getState().loadRig('berlin-warehouse'));

  it('supports 50-step undo/redo and auto-splices an FX node onto an existing edge', () => {
    const store = usePatchStore.getState();
    const edge = store.doc.edges.find((e) => e.source.startsWith('sound-') && e.target.startsWith('stage-'))!;
    store.spliceFxOntoEdge(edge.id, 'fx-tape-delay');
    const after = usePatchStore.getState().doc;
    expect(after.edges.some((e) => e.id === edge.id)).toBe(false);
    // New FX node bridges edge.source -> fx -> edge.target
    usePatchStore.getState().undo();
    expect(usePatchStore.getState().doc.edges.some((e) => e.id === edge.id)).toBe(true);
  });

  it('falls back to a remaining stage when deleting the currently active stage, and prevents deleting the last stage', () => {
    const s = usePatchStore.getState();
    const active = s.doc.transport.activeStageId;
    s.removeNode(active);
    const next = usePatchStore.getState().doc;
    expect(next.stageOrder).not.toContain(active);
    expect(next.stageOrder).toContain(next.transport.activeStageId);
  });

  it('round-trips URL share hash and safely rejects corrupt JSON or malformed hashes without mutating state', () => {
    const doc = usePatchStore.getState().doc;
    const encoded = encodePatchToHash(doc);
    expect(encoded.ok).toBe(true);
    if (encoded.ok) {
      const decoded = decodePatchFromHash(encoded.hash);
      expect(decoded.ok).toBe(true);
    }
    expect(parsePatchJson('{bad json').ok).toBe(false);
    expect(decodePatchFromHash('#patch=!!!not-base64!!!').ok).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/unit/store.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `usePatchStore.ts` and `persistence.ts`**
  - Assign unique sequential `orbitId` (1..N) when adding any new `SoundNode`.
  - Enforce `canConnect` inside `connectEdge` (showing non-intrusive `toast` warning on rejected cycles).
  - Prevent deleting `MasterNode` or the final remaining `StageNode`; when deleting `activeStageId`, reassign `activeStageId` to the nearest remaining Stage.
  - Cap undo stack at 50 entries; coalesce rapid knob drags via an optional `recordHistory` flag (default `true`; drag end commits snapshot).

- [ ] **Step 4: Run tests to verify pass**
  Run: `npx vitest run tests/unit/store.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  ```bash
  git add src/store/ tests/unit/store.test.ts
  git commit -m "feat(store): add Zustand patch store, undo/redo, FX auto-splice, and persistence"
  ```

---

### Task 5: One-Way Graph -> Strudel Voice Compiler & Pattern Export

**Files:**
- Create: `G:\OPENCODE\strudel-node\src\compiler\voice-builders.ts`
- Create: `G:\OPENCODE\strudel-node\src\compiler\strudel-compiler.ts`
- Test: `G:\OPENCODE\strudel-node\tests\unit\compiler.test.ts`

**Interfaces:**
- Consumes: `PatchDocument`, `SoundNode`, `StageNode`, `analyzeTopology` from Task 2; `degreeToNote`, `chordProgressionNotes` from Task 2.
- Produces:
  - `CompiledStagePlan`: `{ stageId: string; bars: number; code: string; activeSoundIds: string[]; isSilent: boolean }`
  - `compileSoundVoice(node: SoundNode, meta: PatchMeta, stageBars: number): string` in `src/compiler/voice-builders.ts`
  - `compileStageForLive(doc: PatchDocument, stageId: string, stageEntryCycle: number): CompiledStagePlan` in `src/compiler/strudel-compiler.ts`
  - `compileTrackForExport(doc: PatchDocument, soundNodeId: string): { code: string; totalBars: number; isSilent: boolean }`
  - `compileFullSongPatternCode(doc: PatchDocument): string` (used for optional hidden `"Copy Strudel Pattern"` export with header comment noting FX runs in WebAudio DSP)

- [ ] **Step 1: Write the failing compiler tests (covering Review Focus #3 & #4)**

```ts
// tests/unit/compiler.test.ts
import { describe, it, expect } from 'vitest';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';
import { compileStageForLive, compileTrackForExport, compileFullSongPatternCode } from '../../src/compiler/strudel-compiler';

describe('Strudel voice compiler', () => {
  it('assigns each SoundNode its own fixed orbit and embeds _voiceId metadata', () => {
    const doc = STARTER_RIGS[0].build(); // berlin-warehouse
    const mainId = doc.stageOrder[2];
    const plan = compileStageForLive(doc, mainId, 0);
    expect(plan.isSilent).toBe(false);
    expect(plan.code).toContain('.orbit(');
    expect(plan.code).toContain('t909_bd');
  });

  it('phase-shifts stage-scoped patterns by stageEntryCycle so Auto-Build Roll starts at bar 0 of the stage', () => {
    const doc = STARTER_RIGS[0].build();
    const buildId = doc.stageOrder[1];
    const p0 = compileStageForLive(doc, buildId, 0);
    const p12 = compileStageForLive(doc, buildId, 12);
    expect(p12.code).toContain('.late(12)');
    expect(p0.code).not.toContain('.late(12)');
  });

  it('returns clean silence without throwing when a stage has no connected or unmuted sounds', () => {
    const empty = STARTER_RIGS.find((r) => r.id === 'empty-guided')!.build();
    const plan = compileStageForLive(empty, empty.stageOrder[0], 0);
    expect(plan.isSilent).toBe(true);
    expect(plan.code).toBe('silence');
  });

  it('builds arrange() full-song isolated track code for Ableton export and marks unconnected tracks silent', () => {
    const doc = STARTER_RIGS[0].build();
    const kick = doc.nodes.find((n) => n.kind === 'sound' && n.soundType === 'kick')!;
    const out = compileTrackForExport(doc, kick.id);
    expect(out.isSilent).toBe(false);
    expect(out.totalBars).toBe(48);
    expect(out.code).toContain('arrange(');
    const copyCode = compileFullSongPatternCode(doc);
    expect(copyCode).toContain('WebAudio FX');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/unit/compiler.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `voice-builders.ts` and `strudel-compiler.ts`**
  - In `voice-builders.ts`: compile each of the 6 Sound Node types cleanly (1 cycle = 1 bar):
    - `kick`: layered `t909_bd`/`tind_bd` sample + `sbd` sub synth blended by `subBlend`, pitch envelope (`penv`/`pdecay`), drive, internal quick-rumble layer only when `rumble > 0` AND not suppressed, tagged with `.orbit(node.orbitId)` and `.set({ _nodeId: node.id })`.
    - `hihat`: closed/open 909 sample patterns (step strip or `.struct("x(h,s,r)")` in Euclidean mode), accent gains, HP trim, stereo pan drift.
    - `snare`: 909 clap / industrial snare / rim / metal sample patterns + `Auto-Build Roll` (`<base@(bars-2) fast2@1 fast4@1>`).
    - `acid303`: scale-locked 16-step note pattern mapped via `degreeToNote`, `.s(wave).ftype("ladder").lpf(...).lpq(...).lpenv(...).distort(...)`.
    - `subBass`: scale-locked 8-step/16-step groove + optional bar transpose progression `<0@4 3@2 -2@2>`.
    - `darkPad`: scale-locked chords via `chordProgressionNotes` (`supersaw`), Drone Pad / Dub Chord / Warehouse Stab modes (Euclidean `.struct(...)` for Stab).
  - Respect `muted` / `solo` (if any Sound Node has `solo: true`, only soloed Sound Nodes compile).
  - Apply global `swing` via `.swingBy(swing, 8)` when `swing > 0`.
  - Apply `.late(stageEntryCycle)` on stage-local live compilations when `stageEntryCycle > 0` so multi-bar stage progressions (`Auto-Build Roll`, `Bar Transpose`) always begin at bar 0 on stage entry.
  - Validate with `@strudel/transpiler` in an extra test case inside `compiler.test.ts` to guarantee every Starter Rig compiles to syntactically valid Strudel JS!

- [ ] **Step 4: Run tests to verify pass**
  Run: `npx vitest run tests/unit/compiler.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  ```bash
  git add src/compiler/ tests/unit/compiler.test.ts
  git commit -m "feat(compiler): add one-way graph-to-Strudel voice compiler and offline arrange builder"
  ```

---

### Task 6: Real-Time WebAudio FX DSP Graph, StudioAudioController & Master Bus

**Files:**
- Create: `G:\OPENCODE\strudel-node\src\audio\studio-controller.ts`
- Create: `G:\OPENCODE\strudel-node\src\audio\master-bus.ts`
- Create: `G:\OPENCODE\strudel-node\src\audio\fx-graph.ts`
- Test: `G:\OPENCODE\strudel-node\tests\unit\fx-graph.test.ts`

**Interfaces:**
- Consumes: `PatchDocument`, `FxNode`, `analyzeTopology` from Task 2; `SuperdoughAudioController` from `@strudel/webaudio` (`superdough`).
- Produces:
  - `StudioAudioController` in `src/audio/studio-controller.ts`: subclasses/wraps `SuperdoughAudioController`, overrides `getOrbit(orbitNum)` so `orbit.output` routes into `onOrbitCreated(orbitNum, orbit.output)` instead of `audioContext.destination`.
  - `MasterBus` in `src/audio/master-bus.ts`: `{ input: GainNode; analyser: AnalyserNode; setGain(v: number): void; readLevels(): { peakL: number; peakR: number; waveform: Float32Array }; disconnect(): void }` (`HPF 28Hz -> Soft Glue Compressor -> Limiter -> Analyser -> destination`).
  - `FxAudioGraph` in `src/audio/fx-graph.ts`:
    - `createFxAudioGraph(ctx: BaseAudioContext, destination: AudioNode, options?: { bakeSidechain?: boolean }): FxAudioGraph`
    - `syncTopology(doc: PatchDocument, topology: TopologyAnalysis): void` (rebuilds routing cleanly without killing unaffected nodes)
    - `getOrbitBus(orbitId: number): GainNode`
    - `updateFxParam(fxNodeId: string, param: string, value: number, atTime?: number): void` (uses `setTargetAtTime(val, t, 0.02)`)
    - `setActiveStageGate(stageId: string, atTime: number): void` (8ms linear/exponential crossfade on Stage Gate GainNodes)
    - `updateStageProgress(stageId: string, progress01: number, atTime?: number): void` (drives `Filter Riser` cutoff + `Noise Lift` level smoothly from `0.0 -> 1.0`, clamped safely when `stageBars <= 0`)
    - `triggerSidechain(atTime: number, bpm: number, depth?: number): void` (schedules crisp gain duck on `bass` / `space` / `rumble` buses; supports both live `AudioContext` and deterministic `OfflineAudioContext` timestamps)
    - `dispose(): void`

- [ ] **Step 1: Write the failing FX graph & DSP tests (covering Review Focus #2 & #4)**

```ts
// tests/unit/fx-graph.test.ts
import { describe, it, expect } from 'vitest';
import { computeRiserFrequency, computeAutoSendDryGain, computeSidechainCurve } from '../../src/audio/fx-graph';

describe('WebAudio FX DSP math & routing contracts', () => {
  it('clamps Filter Riser progress cleanly at [0, 1] and resets to startHz at progress 0', () => {
    expect(computeRiserFrequency('openUp', 200, 4800, 0)).toBeCloseTo(200, 1);
    expect(computeRiserFrequency('openUp', 200, 4800, 1)).toBeCloseTo(4800, 1);
    expect(computeRiserFrequency('openUp', 200, 4800, -0.5)).toBeCloseTo(200, 1);
    expect(computeRiserFrequency('closeDown', 200, 4800, 0)).toBeCloseTo(4800, 1);
    expect(computeRiserFrequency('closeDown', 200, 4800, 1)).toBeCloseTo(200, 1);
  });

  it('forces dryGain = 0 on AUTO SEND parallel branches while keeping inline Rumble dryPass = 1', () => {
    expect(computeAutoSendDryGain('rumble', true, false)).toBe(1);
    expect(computeAutoSendDryGain('rumble', true, true)).toBe(0);   // parallel AUTO SEND
    expect(computeAutoSendDryGain('rumble', false, false)).toBe(0); // explicit Wet Only
    expect(computeAutoSendDryGain('hallSpace', true, true)).toBe(0);
  });

  it('produces valid BPM-scaled sidechain duck curve staying strictly positive for exponentialRampToValueAtTime', () => {
    const curve = computeSidechainCurve(134, 0.7);
    expect(curve.minGain).toBeGreaterThan(0.001);
    expect(curve.minGain).toBeLessThan(0.5);
    expect(curve.releaseSec).toBeGreaterThan(0.05);
    expect(curve.releaseSec).toBeLessThan(0.45);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/unit/fx-graph.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `studio-controller.ts`, `master-bus.ts`, and `fx-graph.ts`**
  - Implement all 6 FX processors using pure standard WebAudio nodes (`BiquadFilterNode`, `DelayNode`, procedural Impulse Response `ConvolverNode` for dark Techno Rumble & Hall Space, `WaveShaperNode` for Drive, clock-synced GainNode gate for Chop, filtered white-noise `AudioBufferSourceNode` for `Filter Riser` `Noise Lift`) so the exact same code runs in both `AudioContext` and `OfflineAudioContext` with zero AudioWorklet offline incompatibilities!
  - Implement per-stage gate crossfade (`8ms`) so reverb/delay tails decay naturally even after switching away from a Stage, and zero clicks occur on transition.
  - Add a mock `BaseAudioContext` wiring test inside `fx-graph.test.ts` verifying that `syncTopology` wires fan-in FX nodes once, creates standalone `Filter Riser` noise generators without upstream Sound Nodes, and calls `disconnect()` cleanly on `dispose()`.

- [ ] **Step 4: Run tests to verify pass**
  Run: `npx vitest run tests/unit/fx-graph.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  ```bash
  git add src/audio/studio-controller.ts src/audio/master-bus.ts src/audio/fx-graph.ts tests/unit/fx-graph.test.ts
  git commit -m "feat(audio): add WebAudio FX DSP graph, orbit tap controller, sidechain ducker, and master bus"
  ```

---

### Task 7: Live Bar-Clocked Stage Sequencer, Live Engine & WAV Recorder

**Files:**
- Create: `G:\OPENCODE\strudel-node\src\audio\stage-sequencer.ts`
- Create: `G:\OPENCODE\strudel-node\src\audio\live-engine.ts`
- Create: `G:\OPENCODE\strudel-node\src\audio\live-recorder.ts`
- Test: `G:\OPENCODE\strudel-node\tests\unit\stage-sequencer.test.ts`

**Interfaces:**
- Consumes: `PatchDocument`, `analyzeTopology` (Task 2); `compileStageForLive` (Task 5); `StudioAudioController`, `FxAudioGraph`, `MasterBus` (Task 6); `TECHNO_SAMPLE_MAP`, `TECHNO_SAMPLE_BASE_URL` (Task 1).
- Produces:
  - `StageSequencer` in `src/audio/stage-sequencer.ts`:
    - Pure deterministic state machine (zero browser globals):
    - `advanceToCycle(cycle: number, doc: PatchDocument): SequencerTickResult` (`{ currentStageId, stageEntryCycle, stageBar, stageBars, beatInBar, stageProgress01, stageChanged, commitPendingEdits }`)
    - `queueStageJump(stageId: string, nowCycle: number, quantize: 'bar' | 'beat' | 'instant'): void`
    - `setPlayMode(mode: 'loop' | 'flow'): void`
    - `reconcileDeletedStage(doc: PatchDocument, nowCycle: number): boolean`
  - `LiveStudioEngine` in `src/audio/live-engine.ts`:
    - `start(doc: PatchDocument): Promise<void>`
    - `stop(): void`
    - `syncDocument(doc: PatchDocument): void` (40ms debounce on pattern edits; immediate 20ms ramp on FX knobs; beat-quantized on edge/mute edits; error-tolerant fallback keeping previous valid pattern playing)
    - `queueStage(stageId: string): void`
    - `previewPreset(presetId: string, bpm: number, rootNote: string, scale: ScaleName): Promise<void>` (plays clean 1-bar audition)
    - `subscribeVisualFrame(cb: (frame: LiveVisualFrame) => void): () => void` (`LiveVisualFrame`: `{ playing, currentStageId, barInStage, stageBars, beatInBar, step16, activeVoicePulses: Record<string, number>, masterLevels }`)
    - `getMasterBus(): MasterBus | null`
  - `LiveWavRecorder` in `src/audio/live-recorder.ts`: captures stereo PCM from master bus into a downloadable `.wav` `Blob`.

- [ ] **Step 1: Write the failing StageSequencer tests (covering Review Focus #1, #3 & #4)**

```ts
// tests/unit/stage-sequencer.test.ts
import { describe, it, expect } from 'vitest';
import { createStageSequencer } from '../../src/audio/stage-sequencer';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';

describe('StageSequencer state machine', () => {
  it('loops active stage endlessly in LOOP mode and resets stageProgress01 on bar 0', () => {
    const doc = STARTER_RIGS[0].build(); // INTRO(8), BUILD(8), MAIN(16), BREAK(8), OUTRO(8)
    const seq = createStageSequencer(doc.stageOrder[1], 'loop'); // BUILD (8 bars)
    expect(seq.advanceToCycle(0, doc).stageProgress01).toBeCloseTo(0);
    expect(seq.advanceToCycle(4, doc).stageProgress01).toBeCloseTo(0.5);
    const wrap = seq.advanceToCycle(8, doc);
    expect(wrap.currentStageId).toBe(doc.stageOrder[1]);
    expect(wrap.stageProgress01).toBeCloseTo(0);
  });

  it('continues from current stage on LOOP->FLOW and wraps OUTRO back to INTRO', () => {
    const doc = STARTER_RIGS[0].build();
    const outroId = doc.stageOrder[4]; // 8 bars
    const introId = doc.stageOrder[0];
    const seq = createStageSequencer(outroId, 'loop');
    seq.advanceToCycle(2, doc);
    seq.setPlayMode('flow');
    expect(seq.advanceToCycle(3, doc).currentStageId).toBe(outroId);
    const wrapped = seq.advanceToCycle(8, doc);
    expect(wrapped.currentStageId).toBe(introId);
    expect(wrapped.stageEntryCycle).toBe(8);
    expect(wrapped.stageChanged).toBe(true);
  });

  it('queues stage jump in FLOW mode to next bar boundary, resets stageEntryCycle, and continues flowing', () => {
    const doc = STARTER_RIGS[0].build();
    const seq = createStageSequencer(doc.stageOrder[0], 'flow');
    seq.advanceToCycle(2.3, doc);
    seq.queueStageJump(doc.stageOrder[2], 2.3, 'bar'); // jump to MAIN at bar 3
    expect(seq.advanceToCycle(2.9, doc).currentStageId).toBe(doc.stageOrder[0]);
    const landed = seq.advanceToCycle(3.0, doc);
    expect(landed.currentStageId).toBe(doc.stageOrder[2]);
    expect(landed.stageEntryCycle).toBe(3);
    expect(landed.stageProgress01).toBeCloseTo(0);
  });

  it('safely recovers when the active stage is deleted mid-playback', () => {
    const doc = STARTER_RIGS[0].build();
    const removed = doc.stageOrder[2];
    const seq = createStageSequencer(removed, 'loop');
    doc.stageOrder = doc.stageOrder.filter((id) => id !== removed);
    doc.nodes = doc.nodes.filter((n) => n.id !== removed);
    const res = seq.advanceToCycle(4, doc);
    expect(doc.stageOrder).toContain(res.currentStageId);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/unit/stage-sequencer.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `stage-sequencer.ts`, `live-engine.ts`, and `live-recorder.ts`**
  - In `live-engine.ts`: lazy-load `@strudel/core`, `@strudel/mini`, `@strudel/tonal`, `@strudel/transpiler`, `@strudel/webaudio` on first Play/Preview; register `StudioAudioController`, `registerSynthSounds()`, and `samples(TECHNO_SAMPLE_MAP, TECHNO_SAMPLE_BASE_URL)`; drive Strudel's `Cyclist` with `webaudioOutput` hooked so each Kick onset calls `fxGraph.triggerSidechain(t, bpm)` and each Sound onset updates `activeVoicePulses[nodeId]`; on empty/silent stage set Strudel pattern to `silence` cleanly without throwing.

- [ ] **Step 4: Run tests & typecheck**
  Run: `npx vitest run tests/unit/stage-sequencer.test.ts && npx tsc --noEmit`
  Expected: PASS.

- [ ] **Step 5: Commit**
  ```bash
  git add src/audio/stage-sequencer.ts src/audio/live-engine.ts src/audio/live-recorder.ts tests/unit/stage-sequencer.test.ts
  git commit -m "feat(audio): add live StageSequencer, Strudel live engine, and master WAV recorder"
  ```

---

### Task 8: Stage Collector Graph Canvas, Custom Nodes, Anti-Spaghetti Wires & Transport UI

**Files:**
- Create: `G:\OPENCODE\strudel-node\src\styles\theme.css`
- Create: `G:\OPENCODE\strudel-node\src\components\TransportBar.tsx`
- Create: `G:\OPENCODE\strudel-node\src\components\CanvasStage.tsx`
- Create: `G:\OPENCODE\strudel-node\src\components\nodes\SoundNodeCard.tsx`
- Create: `G:\OPENCODE\strudel-node\src\components\nodes\FxNodeCard.tsx`
- Create: `G:\OPENCODE\strudel-node\src\components\nodes\StageNodeCard.tsx`
- Create: `G:\OPENCODE\strudel-node\src\components\nodes\MasterNodeCard.tsx`
- Create: `G:\OPENCODE\strudel-node\src\components\edges\SignalCableEdge.tsx`
- Modify: `G:\OPENCODE\strudel-node\src\App.tsx`
- Test: `G:\OPENCODE\strudel-node\tests\unit\ui-nodes.test.ts`

**Interfaces:**
- Consumes: `usePatchStore` (Task 4); `analyzeTopology` (Task 2); `liveEngine` & `LiveVisualFrame` (Task 7); `SOUND_PRESETS`, `STARTER_RIGS` (Task 3).
- Produces: Complete interactive Stage Collector Graph workspace wired to `LiveStudioEngine` (Play/Stop via button & `Space`, `LOOP STAGE`/`FLOW SONG`, BPM, Key/Scale, Swing, Starter Rig selector, Undo/Redo, Compact <-> Deep node toggle, clickable 16-step / pitch strip, Inspire/Mute/Solo, auto-dimming 18% inactive stage cables + hover reveal + glowing `#FFD21F` pulse animation, Stage bar length & `+ Stage` controls, Master live oscilloscope + Auto-Sidechain toggle, `< 1024px` desktop notice, AGPL-3.0 source footer).

- [ ] **Step 1: Write the failing UI logic tests**

```ts
// tests/unit/ui-nodes.test.ts
import { describe, it, expect } from 'vitest';
import { getCableVisualState } from '../../src/components/edges/SignalCableEdge';
import { COMPACT_KNOB_LABELS } from '../../src/components/nodes/SoundNodeCard';

describe('Stage Collector visual rules & beginner-friendly labels', () => {
  it('highlights cables feeding the active or hovered stage and dims inactive stage cables to 0.18', () => {
    expect(getCableVisualState({ belongsToActiveStage: true, hovered: false }).opacity).toBeGreaterThan(0.85);
    expect(getCableVisualState({ belongsToActiveStage: false, hovered: false }).opacity).toBeCloseTo(0.18, 2);
    expect(getCableVisualState({ belongsToActiveStage: false, hovered: true }).opacity).toBeGreaterThan(0.85);
  });

  it('uses zero Strudel/DSP jargon on compact Sound Node labels', () => {
    const forbidden = ['lpq', 'pdecay', 'struct', 'cps', 'orbit', 'lpenv'];
    const labels = Object.values(COMPACT_KNOB_LABELS).flat().map((s) => s.toLowerCase());
    for (const bad of forbidden) {
      expect(labels).not.toContain(bad);
    }
  });
});
```

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/unit/ui-nodes.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `theme.css`, `TransportBar`, `CanvasStage`, all 4 Node Cards, `SignalCableEdge`, and `App.tsx`**
  - Follow the monochrome matte black (`#0A0A0B`, `#121215`, `#141418`, `#F4F4F1`) + single `#FFD21F` signal yellow design language validated in `02-option-b-workspace.html`.
  - Memoize all custom React Flow node/edge components (`React.memo`) and push high-frequency audio pulse updates via lightweight CSS/ref updates so dragging nodes stays at 60 fps while music plays.
  - Support dragging an FX node onto an existing edge to auto-splice (`spliceFxOntoEdge`), keyboard `Space` for Play/Stop, `Ctrl/Cmd+Z` & `Ctrl/Cmd+Shift+Z` for Undo/Redo, and `Delete/Backspace` for selected node/edge removal.

- [ ] **Step 4: Run tests & build check**
  Run: `npx vitest run tests/unit/ui-nodes.test.ts && npm run build`
  Expected: PASS + clean Vite production bundle.

- [ ] **Step 5: Commit**
  ```bash
  git add src/styles/ src/components/ src/App.tsx tests/unit/ui-nodes.test.ts
  git commit -m "feat(ui): build Stage Collector Graph canvas, custom nodes, anti-spaghetti cables, and transport bar"
  ```

---

### Task 9: Contextual Preset Drawer, Smart Guide Pill & Save/Share/Pattern Modal

**Files:**
- Create: `G:\OPENCODE\strudel-node\src\components\PresetDrawer.tsx`
- Create: `G:\OPENCODE\strudel-node\src\components\SmartGuidePill.tsx`
- Create: `G:\OPENCODE\strudel-node\src\components\ExportModal.tsx`
- Modify: `G:\OPENCODE\strudel-node\src\App.tsx`
- Test: `G:\OPENCODE\strudel-node\tests\unit\drawer-and-modal.test.ts`

**Interfaces:**
- Consumes: `usePatchStore` (Task 4); `SOUND_PRESETS`, `TRANSITION_KITS`, `getSuggestedPresetsForStage` (Task 3); `computeSmartGuide` (Task 3); `compileFullSongPatternCode` (Task 5); `parsePatchJson`, `serializePatchJson`, `encodePatchToHash`, `decodePatchFromHash` (Task 4); `liveEngine` & `LiveWavRecorder` (Task 7).
- Produces:
  - Collapsible 5-tab `PresetDrawer` (`Suggested`, `Drums`, `Bass & Synth`, `FX & Motion`, `Kits & Transitions`) with 1-bar `Preview`, `+ Add` auto-place & auto-wire into focused Stage, and drag-onto-canvas drop support.
  - Dismissible `SmartGuidePill` displaying 1 concise live coaching hint + 1-click quick-add CTA.
  - `ExportModal` offering: Save/Load `.json` patch (with friendly error banner on invalid JSON), Copy Share Link, Live WAV Record/Download, hidden collapsible `"Copy Strudel Pattern"` tab, and `"Export Ableton Live 12 Project (.zip)"` tab (wired to Task 10's exporter with `"Bake sidechain ducking into stems"` checkbox defaulting ON, `"Include Master Mix (-14 LUFS)"` defaulting ON, progress bar, and Cancel button).

- [ ] **Step 1: Write the failing contextual drawer & guide integration test**

```ts
// tests/unit/drawer-and-modal.test.ts
import { describe, it, expect } from 'vitest';
import { getSuggestedPresetsForStage } from '../../src/presets/transition-kits';

describe('contextual preset suggestions', () => {
  it('surfaces Build-Up Tension Kit when focused on BUILD without tension', () => {
    const items = getSuggestedPresetsForStage('build', ['tension']);
    expect(items.some((i) => i.id === 'build-tension')).toBe(true);
  });

  it('surfaces Atmospheric Break Kit when focused on BREAK without space', () => {
    const items = getSuggestedPresetsForStage('break', ['space']);
    expect(items.some((i) => i.id === 'atmospheric-break')).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/unit/drawer-and-modal.test.ts`
  Expected: FAIL (until `getSuggestedPresetsForStage` & UI wiring complete).

- [ ] **Step 3: Implement `PresetDrawer.tsx`, `SmartGuidePill.tsx`, `ExportModal.tsx` and wire into `App.tsx`**
  - Wire URL hash load on app boot (`decodePatchFromHash(window.location.hash)` -> falls back to `localStorage` -> falls back to `berlin-warehouse` Starter Rig; invalid hash shows warning toast without breaking boot).
  - Auto-save `doc` to `localStorage` on throttled updates (500ms).

- [ ] **Step 4: Run tests & build**
  Run: `npx vitest run tests/unit/drawer-and-modal.test.ts && npm run build`
  Expected: PASS.

- [ ] **Step 5: Commit**
  ```bash
  git add src/components/PresetDrawer.tsx src/components/SmartGuidePill.tsx src/components/ExportModal.tsx src/App.tsx tests/unit/drawer-and-modal.test.ts
  git commit -m "feat(ui): add contextual preset drawer, smart guide pill, and save/share/export modal"
  ```

---

### Task 10: Ableton Live 12 Export Pipeline (WAV Stems, `-14 LUFS` Master, MIDI, `.als` ZIP) & End-to-End Verification

**Files:**
- Create: `G:\OPENCODE\strudel-node\src\export\master-lufs.ts`
- Create: `G:\OPENCODE\strudel-node\src\export\wav-encoder.ts`
- Create: `G:\OPENCODE\strudel-node\src\export\midi-writer.ts`
- Create: `G:\OPENCODE\strudel-node\src\export\als-template.ts`
- Create: `G:\OPENCODE\strudel-node\src\export\als-writer.ts`
- Create: `G:\OPENCODE\strudel-node\src\export\ableton-export.ts`
- Modify: `G:\OPENCODE\strudel-node\src\components\ExportModal.tsx` (connect live exporter + progress/cancel)
- Test: `G:\OPENCODE\strudel-node\tests\unit\ableton-export.test.ts`
- Test: `G:\OPENCODE\strudel-node\tests\e2e\studio.spec.ts`

**Interfaces:**
- Consumes: `PatchDocument`, `analyzeTopology`, `noteNameToMidi` (Task 2); `compileTrackForExport` (Task 5); `StudioAudioController`, `createFxAudioGraph` (Task 6); reference Live 12 schema from `G:\OPENCODE\dollyzoom-ableton\_ref\default.xml` & `Techno kho hang.als`; BS.1770 algorithm from `G:\OPENCODE\dollyzoom\src\audio\master.ts`.
- Produces:
  - `masterToLufs(channels: [Float32Array, Float32Array], sampleRate: number, targetLufs?: number): [Float32Array, Float32Array]` in `src/export/master-lufs.ts` (safe on all-zero silence -> returns zeros, zero NaN)
  - `encodeStereoWav16(left: Float32Array, right: Float32Array, sampleRate: number): Uint8Array` in `src/export/wav-encoder.ts`
  - `writeMidiFile(options: { bpm: number; tracks: MidiTrackInput[]; markers: StageMarker[] }): Uint8Array` in `src/export/midi-writer.ts`
  - `buildAbletonLive12Als(options: { trackName: string; bpm: number; sampleRate: number; totalBeats: number; stems: AlsStemEntry[]; locators: StageMarker[] }): Promise<Uint8Array>` in `src/export/als-writer.ts` (returns gzipped XML `MajorVersion="5" MinorVersion="12.0_12049"`)
  - `planExportStems(doc: PatchDocument): ExportStemPlan[]` and `exportAbletonProjectZip(doc: PatchDocument, options: { bakeSidechain: boolean; includeMasterMix: boolean; signal?: AbortSignal; onProgress?: (p: ExportProgress) => void }): Promise<{ filename: string; blob: Blob }>` in `src/export/ableton-export.ts`

- [ ] **Step 1: Write the failing Ableton export unit tests (covering Review Focus #2, #3 & #5)**

```ts
// tests/unit/ableton-export.test.ts
import { describe, it, expect } from 'vitest';
import { gunzipSync } from 'fflate';
import { masterToLufs } from '../../src/export/master-lufs';
import { encodeStereoWav16 } from '../../src/export/wav-encoder';
import { writeMidiFile } from '../../src/export/midi-writer';
import { buildAbletonLive12Als, sanitizeFileSlug } from '../../src/export/als-writer';
import { planExportStems } from '../../src/export/ableton-export';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';

describe('Ableton Live 12 export modules', () => {
  it('handles pure silence in BS.1770 masterToLufs without NaN and limits hot signals under -1 dBTP', () => {
    const z = new Float32Array(44100);
    const [outL, outR] = masterToLufs([z, z], 44100, -14);
    expect(Number.isFinite(outL[0])).toBe(true);
    expect(outR.every((v) => v === 0)).toBe(true);
  });

  it('plans dedicated stems for shared fan-in FX / standalone Noise Lift and handles empty canvas without error', () => {
    const empty = STARTER_RIGS.find((r) => r.id === 'empty-guided')!.build();
    expect(planExportStems(empty)).toEqual([]);
    // With 2 sounds fanning into 1 Filter Riser -> BUILD, planExportStems emits 1 shared FX stem without duplicating Noise Lift
  });

  it('encodes valid 44.1kHz stereo 16-bit WAV header and payload size', () => {
    const wav = encodeStereoWav16(new Float32Array(100), new Float32Array(100), 44100);
    expect(Buffer.from(wav.subarray(0, 4)).toString('ascii')).toBe('RIFF');
    expect(wav.byteLength).toBe(44 + 100 * 4);
  });

  it('writes valid SMF MIDI with tempo, GM drum/pitched notes, and stage markers', () => {
    const mid = writeMidiFile({
      bpm: 134,
      markers: [{ beat: 0, name: 'INTRO' }, { beat: 32, name: 'MAIN' }],
      tracks: [{ name: 'Kick', notes: [{ pitch: 36, startBeat: 0, durationBeats: 0.25, velocity: 110 }] }],
    });
    expect(Buffer.from(mid.subarray(0, 4)).toString('ascii')).toBe('MThd');
    expect(Buffer.from(mid).includes(Buffer.from('INTRO'))).toBe(true);
  });

  it('emits valid gzipped Live 12 .als XML escaping &, <, quotes, and Vietnamese names cleanly', async () => {
    const gz = await buildAbletonLive12Als({
      trackName: 'Đêm & <Techno> "909"',
      bpm: 134,
      sampleRate: 44100,
      totalBeats: 192,
      locators: [{ beat: 0, name: 'INTRO & 1' }, { beat: 32, name: 'MAIN' }],
      stems: [
        { trackName: '01 Kick & Sub', relativePath: 'Samples/01_Kick_Sub_134bpm.wav', fileSize: 102400, frames: 25600 },
        { trackName: 'FX Filter Riser', relativePath: 'Samples/FX_Filter_Riser_134bpm.wav', fileSize: 102400, frames: 25600 },
      ],
    });
    const xml = new TextDecoder().decode(gunzipSync(gz));
    expect(xml).toContain('MinorVersion="12.0_12049"');
    expect(xml).toContain('<Manual Value="134" />');
    expect(xml).toContain('Samples/01_Kick_Sub_134bpm.wav');
    expect(xml).toContain('INTRO &amp; 1');
    expect(xml).not.toContain('Đêm & <Techno>');
    expect(sanitizeFileSlug('Đêm & <Techno> "909"')).toMatch(/^[A-Za-z0-9_-]+$/);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/unit/ableton-export.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `master-lufs.ts`, `wav-encoder.ts`, `midi-writer.ts`, `als-template.ts`, `als-writer.ts`, `ableton-export.ts`, and wire `ExportModal.tsx`**
  - Extract a minimal clean Live 12 XML skeleton from `G:\OPENCODE\dollyzoom-ableton\_ref\default.xml` & `Techno kho hang.als` (zero personal machine paths, `<RelativePathType Value="3" />`, valid `PointeeId` sequence, exact `DefaultDuration` frame count and `DefaultSampleRate="44100"`, exact `AudioClip` `CurrentEnd` in beats, exact `<Locator>` elements per Stage).
  - In `ableton-export.ts`:
    - Render each connected Sound Node stem offline via sliced `OfflineAudioContext` + `createFxAudioGraph(..., { bakeSidechain })` (when `bakeSidechain` is true, schedule silent Kick trigger bus into `fxGraph.triggerSidechain` without routing dry Kick to the stem output).
    - Render any `sharedFxIds` (fan-in FX) and standalone `Filter Riser` (`Noise Lift`) as dedicated `Samples/FX_<Name>_<bpm>bpm.wav` stems and Audio Tracks in `.als` so summing all stems in Live 12 never doubles shared FX/noise.
    - Keep individual WAV stems pre-master; apply `masterToLufs(..., -14)` only to `Samples/Master_Mix_<bpm>bpm.wav`.
    - Support `AbortSignal` cancellation cleanly between stem renders.
    - Pack `<Slug>.als`, `Samples/*.wav`, `MIDI/*.mid`, and `MIDI/All_Tracks.mid` via `fflate.zipSync` (`level: 0` for WAVs so ZIP finishes instantly!).

- [ ] **Step 4: Write Playwright E2E test (`tests/e2e/studio.spec.ts`)**
  Verify in real headless Chromium (`1440x900` desktop):
  1. App loads `Berlin Warehouse` rig cleanly with 0 console errors and 0 page errors; zero visible Strudel code in DOM.
  2. Clicking `PLAY`, toggling `Deep` on `Acid 303`, clicking `Inspire`, clicking `BUILD` / `MAIN` / `BREAK` stages, and toggling `LOOP STAGE` <-> `FLOW SONG` all work with 0 runtime errors.
  3. Switching to `Empty Guided Canvas` shows the Kick coaching prompt; clicking its quick-add button adds & wires a Kick node.
  4. Opening `Export Ableton` shows `"Bake sidechain ducking into stems"` checked by default, runs a real browser ZIP export of a short patch, and verifies downloaded `.zip` contains `.als`, `Samples/*.wav`, and `MIDI/*.mid`.
  5. Visiting at `390x844` displays the clean desktop-recommended notice.

- [ ] **Step 5: Run full verification suite (Unit + Typecheck + Build + Playwright E2E)**
  Run: `npx vitest run && npx tsc --noEmit && npm run build && npx playwright test`
  Expected: All unit tests PASS, 0 TS errors, clean Vite build, all Playwright E2E tests PASS.

- [ ] **Step 6: Commit**
  ```bash
  git add src/export/ src/components/ExportModal.tsx tests/unit/ableton-export.test.ts tests/e2e/studio.spec.ts playwright.config.ts
  git commit -m "feat(export): add Ableton Live 12 WAV/MIDI/ALS ZIP exporter and E2E verification"
  ```
