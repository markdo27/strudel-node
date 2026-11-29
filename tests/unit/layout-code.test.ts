import { describe, expect, it, vi } from 'vitest';
// @ts-expect-error The Strudel util module ships without types; only code2hash is used.
import { code2hash } from '../../node_modules/@strudel/core/util.mjs';
import {
  createCodeOverrideStore,
  normalizeOverrideCode,
  overrideExpression,
  withCodeOverride,
} from '../../src/audio/code-override';
import { anchoredPosition } from '../../src/components/anchored-popover';
import { partCode, samplesLine, strudelHash, strudelProgram, strudelUrl, targetStageId } from '../../src/components/code/code-sources';
import { tokenize, type CodeToken } from '../../src/components/code/tokenize';
import { resolveStudioKey } from '../../src/components/shortcuts/studio-keys';
import type { CompiledStagePlan } from '../../src/compiler/strudel-compiler';
import type { PatchDocument } from '../../src/model/schema';
import {
  clampCodeHeight,
  CODE_PANEL_HEIGHT_KEY,
  DEFAULT_CODE_HEIGHT,
  MIN_CODE_HEIGHT,
  MIN_WORKSPACE_ABOVE,
  readCodeHeight,
} from '../../src/store/code-panel';
import {
  clampSplitRatio,
  DEFAULT_SPLIT_RATIO,
  MIN_LEFT_PX,
  MIN_RIGHT_PX,
  ratioFromPointer,
  readSplitRatio,
  saveSplitRatio,
  SPLIT_RATIO_KEY,
} from '../../src/store/split-ratio';
import { readSavedView, useViewStore, VIEW_KEY } from '../../src/store/view';
import { usePatchStore } from '../../src/store/usePatchStore';

function memoryStorage(seed: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(seed));
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => {
      data.delete(key);
    },
    setItem: (key, value) => {
      data.set(key, String(value));
    },
  };
}

function brokenStorage(): Storage {
  const fail = () => {
    throw new Error('quota');
  };
  return { length: 0, clear: fail, getItem: fail, key: fail, removeItem: fail, setItem: fail };
}

describe('split ratio', () => {
  it('keeps both panes at their minimum width', () => {
    const width = 1200;
    expect(clampSplitRatio(0.05, width)).toBeCloseTo(MIN_LEFT_PX / width);
    expect(clampSplitRatio(0.97, width)).toBeCloseTo(1 - MIN_RIGHT_PX / width);
    expect(clampSplitRatio(0.5, width)).toBe(0.5);
  });

  it('shares a too-narrow row evenly and survives bad numbers', () => {
    expect(clampSplitRatio(0.8, MIN_LEFT_PX + MIN_RIGHT_PX - 1)).toBe(DEFAULT_SPLIT_RATIO);
    expect(clampSplitRatio(Number.NaN, 1200)).toBe(DEFAULT_SPLIT_RATIO);
    expect(clampSplitRatio(0.99, 0)).toBe(0.9);
    expect(clampSplitRatio(0.01, Number.NaN)).toBe(0.1);
  });

  it('turns a pointer position into a ratio', () => {
    expect(ratioFromPointer(600, 200, 800)).toBe(0.5);
    expect(ratioFromPointer(600, 200, 0)).toBe(DEFAULT_SPLIT_RATIO);
  });

  it('persists the ratio and ignores bad saved values', () => {
    const store = memoryStorage();
    expect(readSplitRatio(store)).toBe(DEFAULT_SPLIT_RATIO);
    saveSplitRatio(0.61234, store);
    expect(store.getItem(SPLIT_RATIO_KEY)).toBe('0.612');
    expect(readSplitRatio(store)).toBe(0.612);
    expect(readSplitRatio(memoryStorage({ [SPLIT_RATIO_KEY]: '1.4' }))).toBe(DEFAULT_SPLIT_RATIO);
    expect(readSplitRatio(memoryStorage({ [SPLIT_RATIO_KEY]: 'wide' }))).toBe(DEFAULT_SPLIT_RATIO);
    expect(readSplitRatio(brokenStorage())).toBe(DEFAULT_SPLIT_RATIO);
    expect(() => saveSplitRatio(0.4, brokenStorage())).not.toThrow();
  });
});

describe('view store with SPLIT', () => {
  it('reads all three saved views', () => {
    expect(readSavedView(memoryStorage({ [VIEW_KEY]: 'split' }))).toBe('split');
    expect(readSavedView(memoryStorage({ [VIEW_KEY]: 'grid' }))).toBe('tracks');
  });

  it('toggles SPLIT back to the last single screen and keeps SPLIT for row and badge clicks', () => {
    const view = useViewStore.getState();
    view.setView('sound');
    view.toggleSplit();
    expect(useViewStore.getState().view).toBe('split');
    useViewStore.getState().showTracks();
    useViewStore.getState().showNode('n1');
    expect(useViewStore.getState()).toMatchObject({ view: 'split', focusNodeId: 'n1' });
    useViewStore.getState().toggleSplit();
    expect(useViewStore.getState().view).toBe('sound');
    useViewStore.getState().showTracks();
    expect(useViewStore.getState().view).toBe('tracks');
  });

  it('counts canvas fit requests', () => {
    const before = useViewStore.getState().fitRequest;
    useViewStore.getState().requestCanvasFit();
    expect(useViewStore.getState().fitRequest).toBe(before + 1);
  });

  it('maps B to SPLIT and C to the CODE panel', () => {
    const press = (key: string) =>
      resolveStudioKey({ key, code: '', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, repeat: false }, document.body);
    expect(press('b')).toEqual({ kind: 'split' });
    expect(press('c')).toEqual({ kind: 'code' });
  });
});

describe('anchored popover', () => {
  it('sits under the button with right edges aligned, inside the window', () => {
    const anchor = { top: 10, bottom: 40, left: 900, right: 1000 };
    expect(anchoredPosition(anchor, 240, 1280)).toEqual({ top: 46, left: 760 });
    expect(anchoredPosition({ ...anchor, left: 0, right: 100 }, 240, 1280).left).toBe(8);
    expect(anchoredPosition({ ...anchor, right: 1400 }, 240, 1280).left).toBe(1280 - 240 - 8);
  });
});

describe('code panel height', () => {
  it('clamps between the minimum and what leaves the workspace usable', () => {
    expect(clampCodeHeight(40, 800)).toBe(MIN_CODE_HEIGHT);
    expect(clampCodeHeight(900, 800)).toBe(800 - MIN_WORKSPACE_ABOVE);
    expect(clampCodeHeight(300, Number.NaN)).toBe(300);
    expect(clampCodeHeight(Number.NaN, 800)).toBe(DEFAULT_CODE_HEIGHT);
  });

  it('reads a saved height and falls back on bad values', () => {
    expect(readCodeHeight(memoryStorage({ [CODE_PANEL_HEIGHT_KEY]: '320' }))).toBe(320);
    expect(readCodeHeight(memoryStorage({ [CODE_PANEL_HEIGHT_KEY]: '12' }))).toBe(DEFAULT_CODE_HEIGHT);
    expect(readCodeHeight(brokenStorage())).toBe(DEFAULT_CODE_HEIGHT);
  });
});

function kinds(tokens: CodeToken[]): [string, string][] {
  return tokens.filter((t) => t.kind !== 'plain').map((t) => [t.kind, t.text]);
}

describe('tokenizer', () => {
  it('gives the code back unchanged', () => {
    const code = 'stack(\n  s("bd*4").gain(0.9), // kick\n  note(`c2 e2`).lpf(800)\n)';
    expect(tokenize(code).map((t) => t.text).join('')).toBe(code);
  });

  it('finds strings, numbers, method names and comments', () => {
    const tokens = tokenize('s("bd*4").gain(.85).late(2) /* x */ // end');
    expect(kinds(tokens)).toEqual([
      ['method', 's'],
      ['string', '"bd*4"'],
      ['method', 'gain'],
      ['number', '.85'],
      ['method', 'late'],
      ['number', '2'],
      ['comment', '/* x */'],
      ['comment', '// end'],
    ]);
  });

  it('keeps digits inside names plain and handles escapes and open strings', () => {
    expect(kinds(tokenize('t909_bd'))).toEqual([]);
    expect(kinds(tokenize("'a\\'b' x"))).toEqual([['string', "'a\\'b'"]]);
    expect(kinds(tokenize('"open\nnext'))).toEqual([['string', '"open']]);
    expect(kinds(tokenize('a . b ()'))).toEqual([['method', 'b']]);
  });
});

function plan(code: string, bars = 8): CompiledStagePlan {
  return { stageId: 's1', bars, code, activeSoundIds: ['k'], isSilent: code === 'silence' };
}

describe('code override state', () => {
  it('wraps custom code as one pattern and shifts it to the part start', () => {
    expect(normalizeOverrideCode('  s("bd");; \n')).toBe('s("bd")');
    expect(overrideExpression('s("bd");')).toBe('(s("bd")\n)');
    expect(overrideExpression('s("bd")', 16)).toBe('(s("bd")\n).late(16)');
    expect(overrideExpression('s("bd")', 1 / 3)).toBe('(s("bd")\n).late(0.333333)');
  });

  it('sets, replaces and clears overrides immutably and tells listeners', () => {
    const store = createCodeOverrideStore();
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    const empty = store.all();
    store.set('s1', 's("bd")');
    expect(empty.size).toBe(0);
    expect(store.get('s1')).toBe('s("bd")');
    store.set('s1', 's("bd");');
    expect(listener).toHaveBeenCalledTimes(1);
    store.set('s2', '   ');
    store.set('s2', 'note("c")');
    const before = store.all();
    store.clear('s1');
    expect(before.has('s1')).toBe(true);
    expect([...store.all().keys()]).toEqual(['s2']);
    store.clear('missing');
    store.clearAll();
    expect(store.all().size).toBe(0);
    expect(listener).toHaveBeenCalledTimes(4);
    unsubscribe();
    store.set('s3', 's("hh")');
    expect(listener).toHaveBeenCalledTimes(4);
  });

  it('plays custom code only for its own part and keeps the part sounds', () => {
    const store = createCodeOverrideStore();
    const compile = vi.fn((_doc: PatchDocument, stageId: string) => ({ ...plan('stack(a, b)'), stageId }));
    const live = withCodeOverride(compile, store);
    const doc = {} as PatchDocument;
    expect(live(doc, 's1', 0).code).toBe('stack(a, b)');
    store.set('s1', 's("bd")');
    expect(live(doc, 's1', 8)).toMatchObject({ code: '(s("bd")\n).late(8)', activeSoundIds: ['k'], isSilent: false });
    expect(live(doc, 's2', 0).code).toBe('stack(a, b)');
  });
});

describe('code sources', () => {
  it('builds the Strudel share hash the way Strudel does', () => {
    const code = 'note("c e g")\n// ő ü 漢';
    expect(strudelHash(code)).toBe(code2hash(code));
    expect(strudelUrl('x')).toBe(`https://strudel.cc/#${code2hash('x')}`);
  });

  it('adds samples and the tempo to a part, and only samples to the full song', () => {
    const origin = 'https://example.test';
    expect(samplesLine(origin)).toContain('"https://example.test/samples/techno/"');
    const part = strudelProgram('s("bd")', 132, origin, false).split('\n');
    expect(part[1]).toBe('setcps(132/60/4);');
    expect(part[part.length - 1]).toBe('s("bd")');
    expect(strudelProgram('arrange()', 132, origin, true)).not.toContain('setcps');
  });

  it('follows the focused part unless pinned, and the song has no part', () => {
    expect(targetStageId({ kind: 'follow' }, 'a')).toBe('a');
    expect(targetStageId({ kind: 'part', stageId: 'b' }, 'a')).toBe('b');
    expect(targetStageId({ kind: 'song' }, 'a')).toBeNull();
  });

  it('shows a part from its start, with no late shift', () => {
    const doc = usePatchStore.getState().doc;
    const stageId = doc.stageOrder[0];
    expect(stageId).toBeTruthy();
    expect(partCode(doc, stageId ?? '')).not.toMatch(/\.late\(/u);
  });
});
