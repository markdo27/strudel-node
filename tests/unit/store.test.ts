import { describe, it, expect, beforeEach } from 'vitest';
import { validatePatchDocument, type PatchDocument, type SoundNode } from '../../src/model/schema';
import { analyzeTopology } from '../../src/model/topology';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';
import {
  STORAGE_KEY,
  MAX_HASH_BYTES,
  savePatchToStorage,
  loadPatchFromStorage,
  serializePatchJson,
  parsePatchJson,
  encodePatchToHash,
  decodePatchFromHash,
} from '../../src/store/persistence';
import { MAX_UNDO_HISTORY, usePatchStore } from '../../src/store/usePatchStore';

function resetStoreToRig(rigId = 'berlin-warehouse'): void {
  const rig = STARTER_RIGS.find((r) => r.id === rigId)!;
  usePatchStore.setState({
    doc: rig.build(),
    past: [],
    future: [],
    selectedNodeId: null,
    hoveredNodeId: null,
    toast: null,
  });
}

describe('persistence codec & storage', () => {
  it('round-trips a PatchDocument through savePatchToStorage and loadPatchFromStorage', () => {
    const map = new Map<string, string>();
    const mockStorage = {
      get length() {
        return map.size;
      },
      clear: () => map.clear(),
      getItem: (key: string) => map.get(key) ?? null,
      key: (index: number) => Array.from(map.keys())[index] ?? null,
      removeItem: (key: string) => {
        map.delete(key);
      },
      setItem: (key: string, value: string) => {
        map.set(key, value);
      },
    } satisfies Storage;

    const doc = STARTER_RIGS[0].build();
    savePatchToStorage(doc, mockStorage);
    expect(mockStorage.getItem(STORAGE_KEY)).toBeTruthy();

    const loaded = loadPatchFromStorage(mockStorage);
    expect(loaded).toEqual(doc);
  });

  it('handles storage QuotaExceededError and corrupt stored payloads safely without throwing', () => {
    const throwingStorage = {
      get length() {
        return 0;
      },
      clear: () => undefined,
      getItem: () => '{not-valid-json',
      key: () => null,
      removeItem: () => undefined,
      setItem: () => {
        throw new DOMException('QuotaExceededError', 'QuotaExceededError');
      },
    } satisfies Storage;

    const doc = STARTER_RIGS[0].build();
    expect(() => savePatchToStorage(doc, throwingStorage)).not.toThrow();
    expect(loadPatchFromStorage(throwingStorage)).toBeNull();
  });

  it('serializes pretty JSON and rejects malformed or schema-invalid JSON in parsePatchJson', () => {
    const doc = STARTER_RIGS[0].build();
    const json = serializePatchJson(doc);
    expect(json).toContain('\n  "schemaVersion": 1');

    const okRes = parsePatchJson(json);
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.doc).toEqual(doc);
    }

    const syntaxErr = parsePatchJson('{broken json');
    expect(syntaxErr.ok).toBe(false);

    const schemaErr = parsePatchJson(JSON.stringify({ schemaVersion: 99, meta: {} }));
    expect(schemaErr.ok).toBe(false);
  });

  it('round-trips through encodePatchToHash and decodePatchFromHash and rejects corrupt or oversized hashes', () => {
    const doc = STARTER_RIGS[0].build();
    const encoded = encodePatchToHash(doc);
    expect(encoded.ok).toBe(true);
    if (!encoded.ok) return;

    expect(encoded.hash.startsWith('#patch=')).toBe(true);
    expect(encoded.hash.slice('#patch='.length)).not.toContain('=');
    expect(encoded.hash.length).toBeLessThanOrEqual(MAX_HASH_BYTES);

    const decoded = decodePatchFromHash(encoded.hash);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.doc).toEqual(doc);
    }

    expect(decodePatchFromHash('').ok).toBe(false);
    expect(decodePatchFromHash('#other=123').ok).toBe(false);
    expect(decodePatchFromHash('#patch=!!!not-base64!!!').ok).toBe(false);
    expect(decodePatchFromHash('#patch=YWJjZGVm').ok).toBe(false);

    // Oversized patch fails cleanly with { ok: false, reason }
    const hugeDoc = STARTER_RIGS[0].build();
    hugeDoc.meta.name = Array.from({ length: 25000 }, (_, i) => String.fromCharCode(65 + (i % 26))).join('');
    for (let i = 0; i < 400; i++) {
      hugeDoc.nodes.push({
        id: `extra-fx-${i}`,
        kind: 'fx',
        fxType: 'filter',
        label: `Filter ${i} ${Math.sin(i)}`,
        presetId: 'fx-filter',
        position: { x: 480 + (i % 7), y: 80 + i * 17 },
        bypassed: i % 2 === 0,
        params: { mode: 'lowpass', tone: (i % 100) / 100, resonance: (i % 73) / 100, autoMove: (i % 51) / 100 },
      });
    }
    const oversized = encodePatchToHash(hugeDoc);
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) {
      expect(oversized.reason.length).toBeGreaterThan(0);
    }
  });
});

describe('usePatchStore', () => {
  beforeEach(() => {
    resetStoreToRig('berlin-warehouse');
  });

  it('initializes with berlin-warehouse and supports loadRig and 50-step undo/redo cap + future clear', () => {
    expect(usePatchStore.getState().doc.meta.name).toBe('Berlin Warehouse');
    expect(MAX_UNDO_HISTORY).toBe(50);

    usePatchStore.getState().loadRig('acid-peak');
    expect(usePatchStore.getState().doc.meta.name).toBe('Acid Peak Hour');
    expect(usePatchStore.getState().past).toHaveLength(1);

    usePatchStore.getState().undo();
    expect(usePatchStore.getState().doc.meta.name).toBe('Berlin Warehouse');
    expect(usePatchStore.getState().future).toHaveLength(1);

    usePatchStore.getState().redo();
    expect(usePatchStore.getState().doc.meta.name).toBe('Acid Peak Hour');

    // Reset and push 60 undoable BPM updates -> capped at 50
    resetStoreToRig('berlin-warehouse');
    for (let i = 1; i <= 60; i++) {
      usePatchStore.getState().updateMeta({ bpm: 100 + i });
    }
    expect(usePatchStore.getState().doc.meta.bpm).toBe(160);
    expect(usePatchStore.getState().past).toHaveLength(50);

    // Undo once -> 159, then make a new mutation -> future clears
    usePatchStore.getState().undo();
    expect(usePatchStore.getState().doc.meta.bpm).toBe(159);
    expect(usePatchStore.getState().future).toHaveLength(1);

    usePatchStore.getState().updateMeta({ bpm: 142 });
    expect(usePatchStore.getState().future).toHaveLength(0);
    expect(usePatchStore.getState().doc.meta.bpm).toBe(142);

    // Undo all 50 steps -> oldest retained state had bpm 110 (since 101..110 evicted? 60 edits: past[0] is initial 134, then 101..159 => last 50 are 110..159)
    for (let i = 0; i < 60; i++) {
      usePatchStore.getState().undo();
    }
    expect(usePatchStore.getState().past).toHaveLength(0);
    expect(usePatchStore.getState().doc.meta.bpm).toBe(110);
  });

  it('splices an FX node onto an existing edge at midpoint and reverses cleanly on undo', () => {
    const initial = usePatchStore.getState().doc;
    const kickToIntro = initial.edges.find((e) => e.source === 'kick-main' && e.target === 'intro')!;
    expect(kickToIntro).toBeDefined();

    const edgeCountBefore = initial.edges.length;
    const nodeCountBefore = initial.nodes.length;

    const fxId = usePatchStore.getState().spliceFxOntoEdge(kickToIntro.id, 'fx-filter');
    expect(fxId).toBeTruthy();

    const after = usePatchStore.getState().doc;
    expect(after.nodes).toHaveLength(nodeCountBefore + 1);
    expect(after.edges).toHaveLength(edgeCountBefore + 1);
    expect(after.edges.some((e) => e.id === kickToIntro.id)).toBe(false);
    expect(after.edges.some((e) => e.source === 'kick-main' && e.target === fxId)).toBe(true);
    expect(after.edges.some((e) => e.source === fxId && e.target === 'intro')).toBe(true);

    const fxNode = after.nodes.find((n) => n.id === fxId)!;
    const kickNode = after.nodes.find((n) => n.id === 'kick-main')!;
    const introNode = after.nodes.find((n) => n.id === 'intro')!;
    expect(fxNode.position).toEqual({
      x: Math.round((kickNode.position.x + introNode.position.x) / 2),
      y: Math.round((kickNode.position.y + introNode.position.y) / 2),
    });
    expect(validatePatchDocument(after).ok).toBe(true);

    usePatchStore.getState().undo();
    const undone = usePatchStore.getState().doc;
    expect(undone.nodes).toHaveLength(nodeCountBefore);
    expect(undone.edges).toHaveLength(edgeCountBefore);
    expect(undone.edges.some((e) => e.id === kickToIntro.id)).toBe(true);
  });

  it('adds build-tension Transition Kit chained into BUILD and marks tension role (Ruling 3)', () => {
    resetStoreToRig('empty-guided');
    const createdIds = usePatchStore.getState().addTransitionKit('build-tension', 'build');
    expect(createdIds).toHaveLength(2);

    const doc = usePatchStore.getState().doc;
    const [snareId, riserId] = createdIds;
    expect(doc.edges.some((e) => e.source === snareId && e.target === riserId)).toBe(true);
    expect(doc.edges.some((e) => e.source === riserId && e.target === 'build')).toBe(true);
    expect(validatePatchDocument(doc).ok).toBe(true);

    // Ruling 3 verification: chained snare-build-roll + fx-filter-riser -> build sets tension role
    const analysis = analyzeTopology(doc);
    expect(analysis.stageRoles.build.has('tension')).toBe(true);
    expect(analysis.stageRoles.build.has('perc')).toBe(true);

    // Bypassing the filterRiser still retains tension because active snare has autoBuildRoll: true
    usePatchStore.getState().toggleFxBypass(riserId);
    const bypassedRiserDoc = usePatchStore.getState().doc;
    expect(analyzeTopology(bypassedRiserDoc).stageRoles.build.has('tension')).toBe(true);

    // Muting the snare removes tension since path is no longer active
    usePatchStore.getState().toggleNodeMute(snareId);
    const mutedSnareDoc = usePatchStore.getState().doc;
    expect(analyzeTopology(mutedSnareDoc).stageRoles.build.has('tension')).toBe(false);

    // Also test parallel-to-stage kit (warehouse-rumble)
    const parallelIds = usePatchStore.getState().addTransitionKit('warehouse-rumble', 'main');
    expect(parallelIds).toHaveLength(2);
    const afterParallel = usePatchStore.getState().doc;
    expect(afterParallel.edges.some((e) => e.source === parallelIds[0] && e.target === 'main')).toBe(true);
    expect(afterParallel.edges.some((e) => e.source === parallelIds[1] && e.target === 'main')).toBe(true);
  });

  it('rejects invalid connections and cycles in connectEdge with a warn toast without mutating edges', () => {
    const edgesBefore = usePatchStore.getState().doc.edges;

    // FX -> Sound is invalid
    const fxToSound = usePatchStore.getState().connectEdge('fx-rumble', 'kick-main');
    expect(fxToSound).toBe(false);
    expect(usePatchStore.getState().toast?.kind).toBe('warn');
    expect(usePatchStore.getState().doc.edges).toEqual(edgesBefore);

    // Create FX1 -> FX2, then reject FX2 -> FX1 cycle
    const fx2Id = usePatchStore.getState().addFxFromPreset('fx-filter');
    expect(fx2Id).toBeTruthy();
    expect(usePatchStore.getState().connectEdge('fx-rumble', fx2Id!)).toBe(true);

    const edgesBeforeCycle = usePatchStore.getState().doc.edges;
    usePatchStore.getState().clearToast();
    const cycleRes = usePatchStore.getState().connectEdge(fx2Id!, 'fx-rumble');
    expect(cycleRes).toBe(false);
    expect(usePatchStore.getState().toast?.kind).toBe('warn');
    expect(usePatchStore.getState().doc.edges).toEqual(edgesBeforeCycle);
  });

  it('protects Master and final Stage in removeNode and updates activeStageId to adjacent remaining Stage', () => {
    const edgesBefore = usePatchStore.getState().doc.edges.length;
    usePatchStore.getState().removeNode('master');
    expect(usePatchStore.getState().doc.nodes.some((n) => n.id === 'master')).toBe(true);
    expect(usePatchStore.getState().toast?.kind).toBe('warn');
    expect(usePatchStore.getState().doc.edges).toHaveLength(edgesBefore);

    // Active stage is 'main' (index 2 in ['intro', 'build', 'main', 'break', 'build-2', 'main-2', 'outro'])
    expect(usePatchStore.getState().doc.transport.activeStageId).toBe('main');
    usePatchStore.getState().removeNode('main');

    const afterDeleteMain = usePatchStore.getState().doc;
    expect(afterDeleteMain.nodes.some((n) => n.id === 'main')).toBe(false);
    expect(afterDeleteMain.stageOrder).toEqual(['intro', 'build', 'break', 'build-2', 'main-2', 'outro']);
    expect(['build', 'break']).toContain(afterDeleteMain.transport.activeStageId);
    expect(afterDeleteMain.edges.some((e) => e.target === 'main')).toBe(false);
    expect(validatePatchDocument(afterDeleteMain).ok).toBe(true);

    // Delete remaining stages until only 1 remains, then verify final Stage deletion is blocked
    usePatchStore.getState().removeNode('intro');
    usePatchStore.getState().removeNode('build');
    usePatchStore.getState().removeNode('build-2');
    usePatchStore.getState().removeNode('main-2');
    usePatchStore.getState().removeNode('outro');
    expect(usePatchStore.getState().doc.stageOrder).toEqual(['break']);
    expect(usePatchStore.getState().doc.transport.activeStageId).toBe('break');

    usePatchStore.getState().clearToast();
    usePatchStore.getState().removeNode('break');
    expect(usePatchStore.getState().doc.stageOrder).toEqual(['break']);
    expect(usePatchStore.getState().toast?.kind).toBe('warn');
  });

  it('preserves cables on applySoundPresetToNode and records undoable mutations on inspireNode', () => {
    const beforeDoc = usePatchStore.getState().doc;
    const acidBefore = beforeDoc.nodes.find((n) => n.id === 'acid-main') as SoundNode;
    const edgesBefore = beforeDoc.edges.filter((e) => e.source === 'acid-main');
    expect(edgesBefore.length).toBeGreaterThanOrEqual(2);

    usePatchStore.getState().applySoundPresetToNode('acid-main', 'acid-square-hypnotic');
    const afterPreset = usePatchStore.getState().doc;
    const acidAfter = afterPreset.nodes.find((n) => n.id === 'acid-main') as SoundNode;
    expect(acidAfter.presetId).toBe('acid-square-hypnotic');
    expect(acidAfter.orbitId).toBe(acidBefore.orbitId);
    expect(acidAfter.position).toEqual(acidBefore.position);
    expect(afterPreset.edges.filter((e) => e.source === 'acid-main')).toEqual(edgesBefore);

    // Incompatible preset (kick onto acid303) is rejected safely
    usePatchStore.getState().applySoundPresetToNode('acid-main', 'kick-warehouse-909');
    expect(
      (usePatchStore.getState().doc.nodes.find((n) => n.id === 'acid-main') as SoundNode).presetId,
    ).toBe('acid-square-hypnotic');
    expect(usePatchStore.getState().toast?.kind).toBe('warn');

    // Inspire records undoable mutation
    const preInspireSnapshot = JSON.stringify(acidAfter.params);
    let seed = 7;
    const deterministicRng = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    usePatchStore.getState().inspireNode('acid-main', deterministicRng);
    const inspired = usePatchStore.getState().doc.nodes.find((n) => n.id === 'acid-main') as SoundNode;
    expect(JSON.stringify(inspired.params)).not.toBe(preInspireSnapshot);

    usePatchStore.getState().undo();
    const reverted = usePatchStore.getState().doc.nodes.find((n) => n.id === 'acid-main') as SoundNode;
    expect(JSON.stringify(reverted.params)).toBe(preInspireSnapshot);
  });

  it('supports moveNode without undo spam, stage management, unplugKickFromStage, and safe loadDocument', () => {
    const pastLenBeforeMove = usePatchStore.getState().past.length;
    usePatchStore.getState().moveNode('kick-main', { x: 200, y: 310 });
    expect(usePatchStore.getState().past).toHaveLength(pastLenBeforeMove);
    expect(usePatchStore.getState().doc.nodes.find((n) => n.id === 'kick-main')?.position).toEqual({
      x: 200,
      y: 310,
    });

    // Add stage, update bars, reorder
    const customStageId = usePatchStore.getState().addStage('PEAK 2', 'custom', 32);
    expect(usePatchStore.getState().doc.stageOrder).toContain(customStageId);
    usePatchStore.getState().updateStageBars(customStageId, 16);
    const customStage = usePatchStore.getState().doc.nodes.find((n) => n.id === customStageId);
    expect(customStage?.kind === 'stage' && customStage.bars).toBe(16);

    const currentOrder = usePatchStore.getState().doc.stageOrder;
    usePatchStore.getState().reorderStages([...currentOrder].reverse());
    expect(usePatchStore.getState().doc.stageOrder).toEqual([...currentOrder].reverse());

    // unplugKickFromStage removes direct kick -> stage edges cleanly
    expect(usePatchStore.getState().connectEdge('kick-main', 'break')).toBe(true);
    expect(
      usePatchStore.getState().doc.edges.some((e) => e.source === 'kick-main' && e.target === 'break'),
    ).toBe(true);
    usePatchStore.getState().unplugKickFromStage('break');
    expect(
      usePatchStore.getState().doc.edges.some((e) => e.source === 'kick-main' && e.target === 'break'),
    ).toBe(false);

    // Invalid loadDocument is rejected without overwriting active doc
    const validNameBefore = usePatchStore.getState().doc.meta.name;
    usePatchStore.getState().loadDocument({ bad: true } as unknown as PatchDocument);
    expect(usePatchStore.getState().doc.meta.name).toBe(validNameBefore);
    expect(usePatchStore.getState().toast?.kind).toBe('error');
  });
});
