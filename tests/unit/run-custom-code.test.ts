import { describe, expect, it, vi } from 'vitest';
import type { StrudelBundle } from '../../src/audio/audio-boot';
import { CODE_LABELS } from '../../src/components/code/code-labels';

vi.mock('../../src/audio/live-engine', () => ({ liveEngine: { isPlaying: () => false } }));
vi.mock('../../src/components/playback', () => ({ togglePlayback: async () => undefined }));
vi.mock('../../src/audio/audio-boot', () => ({ loadStrudelBundle: async () => ({}) }));

const { checkCustomCode } = await import('../../src/components/code/run-custom-code');

const PATTERN = { kind: 'pattern' };

/** Just enough of the Strudel bundle: evaluate runs a stand-in that can throw or return anything. */
function fakeBundle(evaluate: (code: string) => unknown): StrudelBundle {
  return {
    core: {
      evaluate: async (code: string) => ({ pattern: evaluate(code) }),
      isPattern: (value: unknown) => value === PATTERN,
      strudelScope: { s: () => PATTERN },
    },
    transpiler: { transpiler: (code: string) => code },
  } as unknown as StrudelBundle;
}

describe('checkCustomCode', () => {
  it('passes code that gives a pattern and wraps it as one expression', async () => {
    const seen: string[] = [];
    const bundle = fakeBundle((code) => {
      seen.push(code);
      return PATTERN;
    });
    await expect(checkCustomCode(bundle, 's("t909_bd*4");  ')).resolves.toEqual({ ok: true });
    expect(seen).toEqual(['(s("t909_bd*4")\n)']);
  });

  it('refuses empty code without evaluating it', async () => {
    const evaluate = vi.fn(() => PATTERN);
    await expect(checkCustomCode(fakeBundle(evaluate), ' ;\n ')).resolves.toEqual({ ok: false, error: CODE_LABELS.emptyError });
    expect(evaluate).not.toHaveBeenCalled();
  });

  it('explains code that is not a pattern, a syntax error and a runtime error', async () => {
    await expect(checkCustomCode(fakeBundle(() => 42), '42')).resolves.toEqual({ ok: false, error: CODE_LABELS.notPattern });
    const syntax = fakeBundle(() => {
      throw new SyntaxError('Unexpected token');
    });
    await expect(checkCustomCode(syntax, 'let a = 1; a')).resolves.toEqual({ ok: false, error: CODE_LABELS.oneExpression });
    const runtime = fakeBundle(() => {
      throw new Error('foo is not defined');
    });
    await expect(checkCustomCode(runtime, 'foo()')).resolves.toEqual({ ok: false, error: 'foo is not defined' });
  });
});
