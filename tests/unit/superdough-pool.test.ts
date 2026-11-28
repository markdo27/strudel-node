import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { patchSuperdoughSource } from '../../config/superdough-context-pool';

describe('superdough AudioContext pool isolation transform', () => {
  it('patches the installed superdough dist bundle cleanly and isolates pools per AudioContext', () => {
    const distPath = path.resolve('node_modules/superdough/dist/index.mjs');
    const raw = readFileSync(distPath, 'utf8');
    const patched = patchSuperdoughSource(raw);

    expect(patched).not.toBe(raw);
    expect(patched).toContain('__ctxPools = /* @__PURE__ */ new WeakMap()');
    expect(patched).toContain('__poolMapFor');
    expect(patched).toContain('node?.context ===');
    expect(patched).toMatch(/new ConstantSourceNode\((\w+)\), (\w+) = \1\.createGain\(\); \2\.gain\.value = 0;/);
  });

  it('throws loudly if upstream superdough changes shape', () => {
    expect(() => patchSuperdoughSource('export const unrelated = 1;')).toThrow(
      /superdough-context-pool/,
    );
  });
});
