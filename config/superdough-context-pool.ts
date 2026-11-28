// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFile } from 'node:fs/promises';
import type { Plugin } from 'vite';

const SUPERDOUGH_DIST_RE = /superdough[\\/]dist[\\/]index\.mjs$/;

/**
 * Upstream superdough@1.3.0 keeps one process-wide nodePools Map, cutGroups array, and
 * activeSoundSources Map without checking node.context. Switching between a live AudioContext
 * and per-stem OfflineAudioContext renders causes getNodeFromPool to return a BiquadFilterNode
 * or AudioWorkletNode owned by a previous context, throwing InvalidAccessError on connect().
 *
 * This transform scopes nodePools per BaseAudioContext via WeakMap and guards cutGroups and
 * polyphony eviction by AudioContext identity. It throws if upstream changes shape so a
 * dependency upgrade can never silently drop the fix.
 */
export function patchSuperdoughSource(code: string): string {
  const ctxGetterMatch = code.match(/(\w+)\s*=\s*\(\)\s*=>\s*(\w+)\s*\|\|\s*(\w+)\(\)/);
  if (!ctxGetterMatch) {
    throw new Error('superdough-context-pool: could not locate getAudioContext() helper');
  }
  const getCtxFn = ctxGetterMatch[1];

  const poolRe =
    /const (\w+) = \/\* @__PURE__ \*\/ new Map\(\), (\w+) = Symbol\("nodePoolKey"\),([\s\S]*?)const (\w+) = \1\.get\((\w+)\) \?\? \[\];\s*\4\.push\(new WeakRef\((\w+)\)\), \1\.set\(\5, \4\);([\s\S]*?), (\w+) = \((\w+), (\w+)\) => \{\s*const (\w+) = \1\.get\(\9\) \?\? \[\];\s*let (\w+), (\w+) = !1;\s*for \(; \11\.length; \)\s*if \(\12 = \11\.pop\(\)\?\.deref\(\), \12 != null && (\w+)\(\12\)\) \{\s*\13 = !0;\s*break;\s*\}\s*return \13 \|\| \(\12 = \10\(\)\), \12\[\2\] = \9, \12;\s*\}/;

  let patched = code.replace(
    poolRe,
    (
      _full,
      mapVar: string,
      keySym: string,
      between: string,
      arrVar: string,
      keyVar: string,
      nodeVar: string,
      mid: string,
      getFn: string,
      keyArg: string,
      factoryArg: string,
      listVar: string,
      outVar: string,
      foundVar: string,
      aliveFn: string,
    ) => {
      const ctxPoolHelper =
        `const ${mapVar} = /* @__PURE__ */ new Map(), __ctxPools = /* @__PURE__ */ new WeakMap(), ` +
        `__poolMapFor = (c) => { if (!c) return ${mapVar}; let m = __ctxPools.get(c); if (!m) { m = /* @__PURE__ */ new Map(); __ctxPools.set(c, m); } return m; }, ` +
        `${keySym} = Symbol("nodePoolKey"),`;
      const releaseTail =
        `const __pm = __poolMapFor(${nodeVar}.context), ${arrVar} = __pm.get(${keyVar}) ?? []; ` +
        `${arrVar}.push(new WeakRef(${nodeVar})), __pm.set(${keyVar}, ${arrVar});`;
      const getBody =
        `, ${getFn} = (${keyArg}, ${factoryArg}) => { ` +
        `const __ac = ${getCtxFn}(), __pm = __poolMapFor(__ac), ${listVar} = __pm.get(${keyArg}) ?? []; ` +
        `let ${outVar}, ${foundVar} = !1; ` +
        `for (; ${listVar}.length; ) ` +
        `if (${outVar} = ${listVar}.pop()?.deref(), ${outVar} != null && (!${outVar}.context || ${outVar}.context === __ac) && ${aliveFn}(${outVar})) { ` +
        `${foundVar} = !0; break; ` +
        `} ` +
        `return ${foundVar} || (${outVar} = ${factoryArg}()), ${outVar}[${keySym}] = ${keyArg}, ${outVar}; ` +
        `}`;
      return ctxPoolHelper + between + releaseTail + mid + getBody;
    },
  );

  if (patched === code) {
    throw new Error('superdough-context-pool: nodePools pattern did not match superdough dist');
  }

  // Guard sample cut-group choking so handles from a previous AudioContext are ignored.
  const cutRe =
    /const (\w+) = (\w+)\[(\w+)\];\s*\1 && \(\1\.node\.gain\.setValueAtTime\(1, (\w+)\), \1\.node\.gain\.linearRampToValueAtTime\(0, \4 \+ 0\.01\)\), \2\[\3\] = (\w+);/;
  const afterCut = patched.replace(
    cutRe,
    (
      _full,
      prevVar: string,
      groupsVar: string,
      cutVar: string,
      timeVar: string,
      handleVar: string,
    ) =>
      `const ${prevVar} = ${groupsVar}[${cutVar}]; ` +
      `${prevVar} && ${prevVar}.node?.context === ${handleVar}.node?.context && (${prevVar}.node.gain.setValueAtTime(1, ${timeVar}), ${prevVar}.node.gain.linearRampToValueAtTime(0, ${timeVar} + 0.01)), ${groupsVar}[${cutVar}] = ${handleVar};`,
  );
  if (afterCut === patched) {
    throw new Error('superdough-context-pool: cutGroups pattern did not match superdough dist');
  }
  patched = afterCut;

  // Guard polyphony eviction so entries from a previous AudioContext are dropped safely.
  const evictRe =
    /(\w+)\?\.node\?\.gain\?\.linearRampToValueAtTime\(0, (\w+)\), \1\?\.stop\?\.\(\2\), (\w+)\.delete\((\w+)\);/;
  const afterEvict = patched.replace(
    evictRe,
    (_full, srcVar: string, endVar: string, mapVar: string, idVar: string) =>
      `if (${srcVar}?.node?.context === ${getCtxFn}()) { ${srcVar}.node.gain?.linearRampToValueAtTime(0, ${endVar}); ${srcVar}.stop?.(${endVar}); } ${mapVar}.delete(${idVar});`,
  );
  if (afterEvict === patched) {
    throw new Error('superdough-context-pool: activeSoundSources pattern did not match superdough dist');
  }
  patched = afterEvict;

  // Fix webAudioTimeout: upstream creates zeroGain via global getAudioContext() instead of
  // its audioContext parameter, crashing when a live note finishes during offline export.
  const timeoutRe =
    /function (\w+)\((\w+), (\w+), (\w+), (\w+)\) \{\s*const (\w+) = new ConstantSourceNode\(\2\), (\w+) = (\w+)\(0\);/;
  const afterTimeout = patched.replace(
    timeoutRe,
    (
      _full,
      fnName: string,
      ctxVar: string,
      cbVar: string,
      startVar: string,
      stopVar: string,
      constVar: string,
      gainVar: string,
    ) =>
      `function ${fnName}(${ctxVar}, ${cbVar}, ${startVar}, ${stopVar}) { ` +
      `const ${constVar} = new ConstantSourceNode(${ctxVar}), ${gainVar} = ${ctxVar}.createGain(); ` +
      `${gainVar}.gain.value = 0;`,
  );
  if (afterTimeout === patched) {
    throw new Error('superdough-context-pool: webAudioTimeout pattern did not match superdough dist');
  }
  return afterTimeout;
}

export function superdoughContextPoolPlugin(): Plugin {
  return {
    name: 'strudel-node-superdough-context-pool',
    enforce: 'pre',
    transform(code, id) {
      if (!SUPERDOUGH_DIST_RE.test(id)) return null;
      return { code: patchSuperdoughSource(code), map: null };
    },
  };
}

export function superdoughEsbuildPlugin() {
  return {
    name: 'strudel-node-superdough-context-pool-esbuild',
    setup(build: {
      onLoad: (
        opts: { filter: RegExp },
        cb: (args: { path: string }) => Promise<{ contents: string; loader: 'js' }>,
      ) => void;
    }) {
      build.onLoad({ filter: SUPERDOUGH_DIST_RE }, async (args) => {
        const raw = await readFile(args.path, 'utf8');
        return { contents: patchSuperdoughSource(raw), loader: 'js' };
      });
    },
  };
}
