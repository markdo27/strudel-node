import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { compileFullSongPatternCode } from '../../src/compiler/strudel-compiler';
import { TrackOrderHandle, type TrackOrderControls } from '../../src/components/tracks/TrackOrderHandle';
import { listTrackRows } from '../../src/model/arrangement';
import { validatePatchDocument } from '../../src/model/schema';
import { moveTrackOrder, orderTrackRows } from '../../src/model/track-order';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';
import { SOUND_PRESETS } from '../../src/presets/sound-presets';
import { decodePatchFromHash, encodePatchToHash, loadPatchFromStorage, parsePatchJson, savePatchToStorage, serializePatchJson } from '../../src/store/persistence';
import { usePatchStore } from '../../src/store/usePatchStore';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const rig = () => STARTER_RIGS.find((entry) => entry.id === 'berlin-warehouse')!.build();
const rowIds = () => listTrackRows(usePatchStore.getState().doc).map((row) => row.id);

describe('track order', () => {
  it('keeps legacy order and puts newly added rows after saved rows', () => {
    const rows = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    expect(orderTrackRows(rows)).toEqual(rows);
    expect(orderTrackRows(rows, ['b', 'a'])).toEqual([rows[1], rows[0], rows[2]]);
    expect(orderTrackRows(rows, ['missing', 'b', 'b'])).toEqual([rows[1], rows[0], rows[2]]);
    expect(moveTrackOrder(['a', 'b', 'c'], 'a', 'c')).toEqual(['b', 'c', 'a']);
    expect(moveTrackOrder(['a', 'b', 'c'], 'c', 'a')).toEqual(['c', 'a', 'b']);
    expect(moveTrackOrder(['a', 'b'], 'missing', 'a')).toBeNull();
    expect(moveTrackOrder(['a', 'b'], 'a', 'a')).toBeNull();
  });

  it('makes one undoable change without changing nodes, orbits, edges, stages or compiled music', () => {
    const doc = rig();
    usePatchStore.setState({ doc, past: [], future: [] });
    const before = rowIds();
    const code = compileFullSongPatternCode(doc);
    usePatchStore.getState().moveTrack(before[0], before[2]);
    const changed = usePatchStore.getState().doc;
    expect(rowIds()).toEqual([before[1], before[2], before[0], ...before.slice(3)]);
    expect(changed.nodes).toBe(doc.nodes);
    expect(changed.edges).toBe(doc.edges);
    expect(changed.stageOrder).toBe(doc.stageOrder);
    expect(compileFullSongPatternCode(changed)).toBe(code);
    expect(usePatchStore.getState().past).toHaveLength(1);
    usePatchStore.getState().undo();
    expect(rowIds()).toEqual(before);
    usePatchStore.getState().redo();
    expect(usePatchStore.getState().doc.trackOrder).toEqual(changed.trackOrder);
    usePatchStore.getState().moveTrack(before[0], before[0]);
    expect(usePatchStore.getState().past).toHaveLength(1);
  });

  it('roundtrips JSON, local save and share link, and rejects malformed ordering', () => {
    const base = rig();
    const trackOrder = listTrackRows(base).map((row) => row.id).reverse();
    const doc = { ...base, trackOrder };
    const parsed = parsePatchJson(serializePatchJson(doc));
    expect(parsed.ok && parsed.doc.trackOrder).toEqual(trackOrder);
    window.localStorage.clear();
    expect(savePatchToStorage(doc)).toBe(true);
    expect(loadPatchFromStorage()?.trackOrder).toEqual(trackOrder);
    const encoded = encodePatchToHash(doc);
    expect(encoded.ok).toBe(true);
    if (!encoded.ok) throw new Error(encoded.reason);
    const decoded = decodePatchFromHash(encoded.hash);
    expect(decoded.ok && decoded.doc.trackOrder).toEqual(trackOrder);
    for (const invalid of ['bad', [trackOrder[0], trackOrder[0]], ['missing'], ['intro']]) {
      expect(validatePatchDocument({ ...base, trackOrder: invalid }).ok).toBe(false);
    }
    expect(validatePatchDocument(base).ok).toBe(true);
  });

  it('includes independent FX rows and cleans deleted IDs from saved order', () => {
    usePatchStore.setState({ doc: rig(), past: [], future: [] });
    const preset = SOUND_PRESETS.find((entry) => entry.kind === 'fx' && entry.fxType === 'filterRiser')!;
    const fxId = usePatchStore.getState().addFxFromPreset(preset.id)!;
    const before = rowIds();
    expect(before).toContain(fxId);
    usePatchStore.getState().moveTrack(fxId, before[0]);
    expect(rowIds()[0]).toBe(fxId);
    usePatchStore.getState().removeNode(fxId);
    expect(usePatchStore.getState().doc.trackOrder).not.toContain(fxId);
    expect(validatePatchDocument(usePatchStore.getState().doc).ok).toBe(true);
    usePatchStore.getState().undo();
    expect(rowIds()[0]).toBe(fxId);
    usePatchStore.getState().removeNodes([fxId, before[0]]);
    expect(validatePatchDocument(usePatchStore.getState().doc).ok).toBe(true);
  });

  it('allows keyboard movement from a focused handle without arrow keys reaching global shortcuts', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const onMove = vi.fn();
    const parentKey = vi.fn();
    const controls: TrackOrderControls = {
      order: ['a', 'b', 'c'], draggingId: null, dropTargetId: null,
      onDragStart: vi.fn(), onDragTarget: vi.fn(), onDragEnd: vi.fn(), onMove,
    };
    act(() => root.render(<div onKeyDown={parentKey}><TrackOrderHandle id="b" name="Bass" controls={controls} /></div>));
    const handle = host.querySelector('button')!;
    handle.focus();
    act(() => handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true })));
    expect(onMove).toHaveBeenCalledWith('b', 'a');
    act(() => handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })));
    expect(onMove).toHaveBeenCalledWith('b', 'c');
    expect(parentKey).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(handle);
    act(() => root.unmount());
    host.remove();
  });
});
