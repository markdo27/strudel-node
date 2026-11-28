import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PatchDocument } from '../../src/model/schema';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';
import {
  AUTOSAVE_INTERVAL_MS,
  applyBootResult,
  createAutosaver,
  resolveBootDocument,
  startAutosave,
} from '../../src/store/boot';
import { STORAGE_KEY, encodePatchToHash, serializePatchJson } from '../../src/store/persistence';
import { usePatchStore } from '../../src/store/usePatchStore';
import { BOOT_LABELS } from '../../src/components/ui-labels';

function rig(id: string): PatchDocument {
  const found = STARTER_RIGS.find((r) => r.id === id);
  if (!found) throw new Error(`missing rig ${id}`);
  return found.build();
}

/** A Storage stand-in that keeps everything in a Map. */
function fakeStorage(entries: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(entries));
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    removeItem: (key: string) => {
      data.delete(key);
    },
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

function linkFor(doc: PatchDocument): string {
  const encoded = encodePatchToHash(doc);
  if (!encoded.ok) throw new Error('could not encode');
  return encoded.hash;
}

describe('boot order: share link, then saved set, then the starter set', () => {
  it('a valid share link wins over a saved set', () => {
    const saved = fakeStorage({ [STORAGE_KEY]: serializePatchJson(rig('acid-peak')) });
    const result = resolveBootDocument({ hash: linkFor(rig('industrial-90s')), storage: saved });
    expect(result.source).toBe('link');
    expect(result.badLink).toBe(false);
    expect(result.doc.meta.name).toBe(rig('industrial-90s').meta.name);
  });

  it('with no link, the saved set comes back', () => {
    const saved = fakeStorage({ [STORAGE_KEY]: serializePatchJson(rig('acid-peak')) });
    const result = resolveBootDocument({ hash: '', storage: saved });
    expect(result.source).toBe('saved');
    expect(result.badLink).toBe(false);
    expect(result.doc.meta.name).toBe('Acid Peak Hour');
  });

  it('a broken link falls back to the saved set and flags the link', () => {
    const saved = fakeStorage({ [STORAGE_KEY]: serializePatchJson(rig('acid-peak')) });
    const result = resolveBootDocument({ hash: '#patch=%%%not-a-patch', storage: saved });
    expect(result.source).toBe('saved');
    expect(result.badLink).toBe(true);
    expect(result.doc.meta.name).toBe('Acid Peak Hour');
  });

  it('a broken link with nothing saved falls back to the Berlin Warehouse starter', () => {
    const result = resolveBootDocument({ hash: '#patch=AAAA', storage: fakeStorage() });
    expect(result.source).toBe('starter');
    expect(result.badLink).toBe(true);
    expect(result.doc.meta.name).toBe('Berlin Warehouse');
  });

  it('corrupt saved data falls back quietly to the starter', () => {
    const result = resolveBootDocument({ hash: '', storage: fakeStorage({ [STORAGE_KEY]: '{not json' }) });
    expect(result.source).toBe('starter');
    expect(result.badLink).toBe(false);
    expect(result.doc.meta.name).toBe('Berlin Warehouse');
  });

  it('a hash that is not a patch link is ignored without a warning', () => {
    const result = resolveBootDocument({ hash: '#about', storage: null });
    expect(result.source).toBe('starter');
    expect(result.badLink).toBe(false);
  });

  it('storage that throws on read counts as nothing saved', () => {
    const throwing = {
      ...fakeStorage(),
      getItem: () => {
        throw new Error('blocked');
      },
    } as Storage;
    expect(resolveBootDocument({ hash: '', storage: throwing }).source).toBe('starter');
  });
});

describe('applying the boot result', () => {
  it('loads a link or saved set without an undo step and warns about a broken link', () => {
    const loadDocument = vi.fn();
    const showToast = vi.fn();
    const doc = rig('acid-peak');
    applyBootResult({ doc, source: 'saved', badLink: true }, { loadDocument, showToast });
    expect(loadDocument).toHaveBeenCalledWith(doc, false);
    expect(showToast).toHaveBeenCalledWith('warn', BOOT_LABELS.badLinkSaved);
  });

  it('keeps the starter already in the store and says so when the link was broken', () => {
    const loadDocument = vi.fn();
    const showToast = vi.fn();
    applyBootResult({ doc: rig('berlin-warehouse'), source: 'starter', badLink: true }, { loadDocument, showToast });
    expect(loadDocument).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith('warn', BOOT_LABELS.badLinkStarter);
  });

  it('a clean boot shows no message', () => {
    const showToast = vi.fn();
    applyBootResult({ doc: rig('acid-peak'), source: 'link', badLink: false }, { loadDocument: vi.fn(), showToast });
    expect(showToast).not.toHaveBeenCalled();
  });
});

describe('autosave', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-28T10:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('writes at most once per 500ms and always writes the latest set at the end', () => {
    expect(AUTOSAVE_INTERVAL_MS).toBe(500);
    const save = vi.fn();
    const saver = createAutosaver(save);
    const [a, b, c] = [rig('acid-peak'), rig('industrial-90s'), rig('hypnotic-minimal')];

    saver.schedule(a);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenLastCalledWith(a);

    vi.advanceTimersByTime(100);
    saver.schedule(b);
    vi.advanceTimersByTime(100);
    saver.schedule(c);
    expect(save).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(299);
    expect(save).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith(c);

    vi.advanceTimersByTime(5000);
    expect(save).toHaveBeenCalledTimes(2);
    saver.dispose();
  });

  it('skips a write when the set did not change', () => {
    const save = vi.fn();
    const initial = rig('acid-peak');
    const saver = createAutosaver(save, AUTOSAVE_INTERVAL_MS, initial);
    saver.schedule(initial);
    vi.advanceTimersByTime(1000);
    expect(save).not.toHaveBeenCalled();
    saver.dispose();
  });

  it('flush writes a pending change straight away; dispose drops it', () => {
    const save = vi.fn();
    const saver = createAutosaver(save);
    const [a, b, c] = [rig('acid-peak'), rig('industrial-90s'), rig('hypnotic-minimal')];
    saver.schedule(a);
    saver.schedule(b);
    saver.flush();
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith(b);
    saver.schedule(c);
    saver.dispose();
    vi.advanceTimersByTime(1000);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('follows the store and only saves when the set itself changed', () => {
    usePatchStore.setState({ doc: rig('berlin-warehouse'), past: [], future: [], toast: null });
    const storage = fakeStorage();
    const stop = startAutosave(storage);

    usePatchStore.getState().setHoveredNode('kick-main');
    vi.advanceTimersByTime(1000);
    expect(storage.getItem(STORAGE_KEY)).toBeNull();

    usePatchStore.getState().loadRig('acid-peak');
    expect(JSON.parse(storage.getItem(STORAGE_KEY) ?? '{}').meta.name).toBe('Acid Peak Hour');

    usePatchStore.getState().loadRig('industrial-90s');
    vi.advanceTimersByTime(AUTOSAVE_INTERVAL_MS);
    expect(JSON.parse(storage.getItem(STORAGE_KEY) ?? '{}').meta.name).toBe(rig('industrial-90s').meta.name);
    stop();

    usePatchStore.getState().loadRig('hypnotic-minimal');
    vi.advanceTimersByTime(AUTOSAVE_INTERVAL_MS);
    expect(JSON.parse(storage.getItem(STORAGE_KEY) ?? '{}').meta.name).toBe(rig('industrial-90s').meta.name);
  });
});
