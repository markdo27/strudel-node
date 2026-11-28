import { describe, expect, it } from 'vitest';
import { gzipSync, strToU8 } from 'fflate';
import type { PatchDocument, SoundNode } from '../../src/model/schema';
import { validatePatchDocument } from '../../src/model/schema';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';
import { SOUND_PRESETS } from '../../src/presets/sound-presets';
import { decodePatchFromHash, parsePatchJson, serializePatchJson } from '../../src/store/persistence';

function rawPatch(): { nodes: Record<string, unknown>[] } & Record<string, unknown> {
  return JSON.parse(JSON.stringify(STARTER_RIGS[0].build()));
}

describe('untrusted patch parameter validation', () => {
  it('accepts every shipped rig and every shipped sound/effect preset', () => {
    for (const rig of STARTER_RIGS) expect(validatePatchDocument(rig.build()).ok, rig.id).toBe(true);
    for (const preset of SOUND_PRESETS) {
      const doc = rawPatch();
      if (preset.kind === 'sound') {
        doc.nodes[0] = { ...doc.nodes[0], soundType: preset.soundType, role: preset.role, params: structuredClone(preset.params) };
      } else {
        const fx = doc.nodes.find((node) => node.kind === 'fx')!;
        fx.fxType = preset.fxType;
        fx.params = structuredClone(preset.params);
      }
      expect(validatePatchDocument(doc).ok, preset.id).toBe(true);
    }
  });

  it.each([{}, { steps: null }, { steps: [null] }, { punch: 'loud' }])('rejects missing or malformed sound controls: %j', (params) => {
    const doc = rawPatch();
    doc.nodes[0].params = params;
    expect(validatePatchDocument(doc).ok).toBe(false);
    expect(parsePatchJson(JSON.stringify(doc)).ok).toBe(false);
  });

  it.each([null, 'loud', Number.NaN, Number.POSITIVE_INFINITY, -1, 2])('rejects invalid normalized parameters: %j', (value) => {
    const doc = rawPatch();
    (doc.nodes[0].params as Record<string, unknown>).punch = value;
    expect(validatePatchDocument(doc).ok).toBe(false);
  });

  it('rejects malformed pitched step objects and missing FX parameters', () => {
    const doc = rawPatch();
    const acid = doc.nodes.find((node) => node.soundType === 'acid303')!;
    const params = acid.params as Record<string, unknown>;
    for (const step of [null, 4, { active: true, degree: 'F', accent: false, slide: false }, { active: true, degree: 0 }]) {
      const original = params.steps;
      params.steps = [step];
      expect(validatePatchDocument(doc).ok).toBe(false);
      params.steps = original;
    }
    doc.nodes.find((node) => node.kind === 'fx')!.params = {};
    expect(validatePatchDocument(doc).ok).toBe(false);
  });

  it.each([-1, 0.5, 999999])('rejects invalid orbit ids: %s', (orbitId) => {
    const doc = rawPatch();
    doc.nodes[0].orbitId = orbitId;
    expect(validatePatchDocument(doc).ok).toBe(false);
  });

  it('rejects duplicate orbit ids to keep voices on isolated audio buses', () => {
    const doc = rawPatch();
    const sounds = doc.nodes.filter((node) => node.kind === 'sound');
    sounds[1].orbitId = sounds[0].orbitId;
    expect(validatePatchDocument(doc).ok).toBe(false);
  });

  it('allows an empty step sequence for a deliberately silent sound', () => {
    const doc: PatchDocument = STARTER_RIGS[0].build();
    (doc.nodes[0] as SoundNode & { params: { steps: number[] } }).params.steps = [];
    expect(parsePatchJson(serializePatchJson(doc)).ok).toBe(true);
  });

  it('rejects oversized share payloads and gzip expansion before parsing a set', () => {
    expect(decodePatchFromHash(`#patch=${'a'.repeat(20_000)}`).ok).toBe(false);
    const packed = gzipSync(strToU8(' '.repeat(5 * 1024 * 1024)));
    const hash = `#patch=${Buffer.from(packed).toString('base64url')}`;
    const result = decodePatchFromHash(hash);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/large|size/i);
    // A false gzip length must not cause an unbounded inflate allocation either.
    packed.fill(0, packed.length - 4);
    const forged = decodePatchFromHash(`#patch=${Buffer.from(packed).toString('base64url')}`);
    expect(forged.ok).toBe(false);
  });
});
