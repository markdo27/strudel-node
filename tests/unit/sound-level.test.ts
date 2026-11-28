import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as strudelCore from '@strudel/core';
import * as strudelMini from '@strudel/mini';
import * as strudelTonal from '@strudel/tonal';
import { transpiler } from '@strudel/transpiler';
import { validatePatchDocument, type PatchDocument, type SoundNode } from '../../src/model/schema';
import {
  SOUND_LEVEL_MAX_DB,
  SOUND_LEVEL_MIN_DB,
  clampSoundLevel,
  isValidSoundLevel,
  soundLevelGain,
} from '../../src/model/sound-level';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';
import { compileSoundVoice } from '../../src/compiler/voice-builders';
import { compileStageForLive, compileTrackForExport } from '../../src/compiler/strudel-compiler';
import { decodePatchFromHash, encodePatchToHash, parsePatchJson } from '../../src/store/persistence';
import { usePatchStore } from '../../src/store/usePatchStore';

function getRig(id: string): PatchDocument {
  const rig = STARTER_RIGS.find((r) => r.id === id);
  if (!rig) throw new Error(`Missing rig ${id}`);
  return rig.build();
}

/** A starter rig with every fader back at 0 dB (the rigs set their mix on the faders). */
function flatRig(id: string): PatchDocument {
  const doc = getRig(id);
  return {
    ...doc,
    nodes: doc.nodes.map((n) => {
      if (n.kind !== 'sound') return n;
      const { level: _level, ...rest } = n;
      return rest as SoundNode;
    }),
  };
}

function withLevel(doc: PatchDocument, nodeId: string, level: unknown): PatchDocument {
  return {
    ...doc,
    nodes: doc.nodes.map((n) => (n.id === nodeId ? ({ ...n, level } as SoundNode) : n)),
  };
}

function soundById(doc: PatchDocument, id: string): SoundNode {
  const node = doc.nodes.find((n): n is SoundNode => n.kind === 'sound' && n.id === id);
  if (!node) throw new Error(`Missing sound ${id}`);
  return node;
}

/** A save from before the level field existed: no sound node carries `level`. */
function legacyDoc(): PatchDocument {
  const doc = getRig('berlin-warehouse');
  const nodes = doc.nodes.map((n) => {
    if (n.kind !== 'sound') return n;
    const { level: _drop, ...rest } = n;
    return rest as SoundNode;
  });
  return { ...doc, nodes };
}

beforeAll(async () => {
  await strudelCore.evalScope(strudelCore, strudelMini, strudelTonal, {
    setcps: () => strudelCore.silence,
    setCps: () => strudelCore.silence,
  });
});

describe('per-sound level (dB)', () => {
  it('maps dB to linear gain and treats a missing level as 0 dB', () => {
    expect(soundLevelGain(undefined)).toBe(1);
    expect(soundLevelGain(0)).toBe(1);
    expect(soundLevelGain(-6)).toBeCloseTo(0.5012, 4);
    expect(soundLevelGain(6)).toBeCloseTo(1.9953, 4);
    expect(soundLevelGain(Number.NaN)).toBe(1);
    expect(clampSoundLevel(10)).toBe(SOUND_LEVEL_MAX_DB);
    expect(clampSoundLevel(-99)).toBe(SOUND_LEVEL_MIN_DB);
    expect(clampSoundLevel(-3.04)).toBe(-3);
    expect(clampSoundLevel(Number.NaN)).toBe(0);
    expect(isValidSoundLevel(-24)).toBe(true);
    expect(isValidSoundLevel(6.01)).toBe(false);
  });

  it('loads old saves and share links that have no level field', () => {
    const old = legacyDoc();
    expect(old.nodes.some((n) => n.kind === 'sound' && 'level' in n)).toBe(false);
    const parsed = parsePatchJson(JSON.stringify(old));
    expect(parsed.ok).toBe(true);
    const encoded = encodePatchToHash(old);
    expect(encoded.ok).toBe(true);
    if (!encoded.ok) return;
    const decoded = decodePatchFromHash(encoded.hash);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    const hat = soundById(decoded.doc, 'hat-main');
    expect(hat.level).toBeUndefined();
    // An old document compiles exactly as before: no velocity trim on a MAIN voice.
    expect(compileSoundVoice(hat, decoded.doc.meta, { stageBars: 16, stageKind: 'main' })).not.toContain('.velocity(');
  });

  it('round-trips a level through a share link and rejects out-of-range levels', () => {
    const doc = withLevel(getRig('berlin-warehouse'), 'hat-main', -4.5);
    const encoded = encodePatchToHash(doc);
    expect(encoded.ok).toBe(true);
    if (!encoded.ok) return;
    const decoded = decodePatchFromHash(encoded.hash);
    expect(decoded.ok && soundById(decoded.doc, 'hat-main').level).toBe(-4.5);
    for (const bad of [7, -25, 'loud', Number.POSITIVE_INFINITY]) {
      expect(validatePatchDocument(withLevel(getRig('berlin-warehouse'), 'hat-main', bad)).ok).toBe(false);
    }
  });

  it('applies the level live and in the export, folded with the stage gain', async () => {
    const doc = withLevel(flatRig('berlin-warehouse'), 'hat-main', -6);
    const live = compileStageForLive(doc, 'main');
    expect(live.code).toContain('.velocity(0.5012)');
    const exported = compileTrackForExport(doc, 'hat-main');
    expect(exported.code).toContain('.velocity(0.5012)');
    // BUILD already sits 9 dB down: -6 dB more folds into one velocity.
    expect(exported.code).toContain('.velocity(0.1754)');

    const { pattern } = await strudelCore.evaluate(live.code, transpiler);
    const hatHits = (pattern as strudelCore.Pattern)
      .queryArc(0, 1)
      .filter((h) => h.hasOnset() && h.value?._nodeId === 'hat-main');
    expect(hatHits.length).toBeGreaterThan(0);
    expect(hatHits.every((h) => Math.abs(Number(h.value.velocity) - 0.5012) < 1e-4)).toBe(true);
    const kickHits = (pattern as strudelCore.Pattern)
      .queryArc(0, 1)
      .filter((h) => h.hasOnset() && h.value?._nodeId === 'kick-main');
    expect(kickHits.every((h) => h.value.velocity === undefined)).toBe(true);
  });
});

describe('starter rigs: the mix lives on the faders', () => {
  it('sets valid fader levels and keeps every rig a valid document', () => {
    for (const rig of STARTER_RIGS) {
      const doc = rig.build();
      expect(validatePatchDocument(doc).ok, rig.id).toBe(true);
      for (const node of doc.nodes) {
        if (node.kind === 'sound' && node.level !== undefined) expect(isValidSoundLevel(node.level)).toBe(true);
      }
    }
    // The kick comes down and the mid stab comes up in the rigs that carry one.
    const berlin = getRig('berlin-warehouse');
    expect(soundById(berlin, 'kick-main').level).toBeLessThan(0);
    expect(soundById(berlin, 'stab-main').level).toBeGreaterThan(0);
    const code = compileStageForLive(berlin, 'main').code;
    expect(code).toContain(`.velocity(${soundLevelGain(soundById(berlin, 'kick-main').level).toFixed(4).replace(/0+$/, '')})`);
  });
});

describe('store: setSoundLevel', () => {
  beforeEach(() => {
    usePatchStore.setState({
      doc: flatRig('berlin-warehouse'),
      past: [],
      future: [],
      selectedNodeId: null,
      hoveredNodeId: null,
      toast: null,
    });
  });

  it('sets a clamped level immutably and records one undo step', () => {
    const before = usePatchStore.getState().doc;
    usePatchStore.getState().setSoundLevel('hat-main', 9);
    const after = usePatchStore.getState().doc;
    expect(after).not.toBe(before);
    expect(soundById(before, 'hat-main').level).toBeUndefined();
    expect(soundById(after, 'hat-main').level).toBe(SOUND_LEVEL_MAX_DB);
    expect(usePatchStore.getState().past).toHaveLength(1);
    usePatchStore.getState().undo();
    expect(soundById(usePatchStore.getState().doc, 'hat-main').level).toBeUndefined();
  });

  it('skips history while dragging and ignores non-sound nodes and no-op changes', () => {
    usePatchStore.getState().setSoundLevel('hat-main', -3.33, false);
    expect(soundById(usePatchStore.getState().doc, 'hat-main').level).toBe(-3.3);
    expect(usePatchStore.getState().past).toHaveLength(0);
    const doc = usePatchStore.getState().doc;
    usePatchStore.getState().setSoundLevel('hat-main', -3.3);
    usePatchStore.getState().setSoundLevel('master', -3);
    usePatchStore.getState().setSoundLevel('missing', -3);
    expect(usePatchStore.getState().doc).toBe(doc);
  });
});
