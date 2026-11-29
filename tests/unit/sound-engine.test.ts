import { afterEach, describe, expect, it, vi } from 'vitest';
import { createContextStateWatcher, type LiveContextState } from '../../src/audio/context-state';
import {
  IR_SWAP_CROSSFADE_SEC,
  IR_SWAP_DEBOUNCE_MS,
  createCrossfadeConvolver,
  getHallImpulse,
  getRumbleImpulse,
  irSizeBucket,
} from '../../src/audio/hall-ir';
import { buildRoutingSignature, mixStateChanged } from '../../src/audio/routing-signature';
import { createStagePlanCache } from '../../src/audio/stage-plan-cache';
import {
  STAGE_CROSSFADE_SEC,
  TAIL_RELEASE_MAX_SEC,
  TAIL_RELEASE_MIN_SEC,
  createStageGateBank,
  findTailCarriers,
  tailReleaseSec,
} from '../../src/audio/stage-routing';
import { compileStageForLive, type CompiledStagePlan } from '../../src/compiler/strudel-compiler';
import type { PatchDocument, SoundNode } from '../../src/model/schema';
import { analyzeTopology } from '../../src/model/topology';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';

const rig = (id: string): PatchDocument => {
  const found = STARTER_RIGS.find((r) => r.id === id);
  if (!found) throw new Error(`rig ${id} missing`);
  return found.build();
};

interface ParamEvent { method: string; value: number; time: number }
class FakeParam {
  value: number;
  events: ParamEvent[] = [];
  constructor(value: number) {
    this.value = value;
  }
  setValueAtTime(value: number, time: number) {
    this.events.push({ method: 'set', value, time });
  }
  linearRampToValueAtTime(value: number, time: number) {
    this.events.push({ method: 'ramp', value, time });
  }
  cancelScheduledValues(time: number) {
    this.events.push({ method: 'cancel', value: Number.NaN, time });
  }
}
class FakeNode {
  connect() {}
  disconnect() {}
}
class FakeGain extends FakeNode {
  gain = new FakeParam(1);
}
class FakeConvolver extends FakeNode {
  buffer: unknown = null;
}

function fakeCtx(sampleRate = 48000, realtime = true) {
  const convolvers: FakeConvolver[] = [];
  let built = 0;
  const ctx = {
    sampleRate,
    currentTime: 1,
    createGain: () => new FakeGain(),
    createConvolver: () => {
      const c = new FakeConvolver();
      convolvers.push(c);
      return c;
    },
    createBuffer: (channels: number, length: number, rate: number) => {
      built += 1;
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return { numberOfChannels: channels, length, sampleRate: rate, getChannelData: (ch: number) => data[ch] };
    },
    ...(realtime ? { close: () => Promise.resolve() } : {}),
  };
  return { ctx: ctx as unknown as BaseAudioContext, convolvers, builds: () => built };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('routing signature', () => {
  it('ignores mute, solo and bypass, which mixStateChanged reports instead', () => {
    const doc = rig('berlin-warehouse');
    const muted: PatchDocument = {
      ...doc,
      nodes: doc.nodes.map((n) => (n.id === 'hat-main' && n.kind === 'sound' ? { ...n, muted: true } : n)),
    };
    const bypassed: PatchDocument = {
      ...doc,
      nodes: doc.nodes.map((n) => (n.id === 'fx-hall' && n.kind === 'fx' ? { ...n, bypassed: true } : n)),
    };
    expect(buildRoutingSignature(muted)).toBe(buildRoutingSignature(doc));
    expect(buildRoutingSignature(bypassed)).toBe(buildRoutingSignature(doc));
    expect(mixStateChanged(doc, muted)).toBe(true);
    expect(mixStateChanged(doc, bypassed)).toBe(true);
    expect(mixStateChanged(doc, { ...doc })).toBe(false);
  });

  it('still changes when a cable is added', () => {
    const doc = rig('berlin-warehouse');
    const rewired = { ...doc, edges: [...doc.edges, { id: 'e-x', source: 'hat-main', target: 'break' }] };
    expect(buildRoutingSignature(rewired)).not.toBe(buildRoutingSignature(doc));
  });
});

describe('stage plan cache', () => {
  it('compiles a Stage once per document and entry cycle', () => {
    const compile = vi.fn((_doc: PatchDocument, stageId: string) => ({ stageId }) as unknown as CompiledStagePlan);
    const cached = createStagePlanCache(compile);
    const doc = rig('berlin-warehouse');
    const first = cached(doc, 'main', 0);
    expect(cached(doc, 'main', 0)).toBe(first);
    cached(doc, 'main', 16);
    cached({ ...doc }, 'main', 0);
    expect(compile).toHaveBeenCalledTimes(3);
  });
});

describe('impulse response cache', () => {
  it('reuses one IR per size bucket, context and sample rate', () => {
    const { ctx, builds } = fakeCtx();
    const a = getHallImpulse(ctx, 0.5);
    const b = getHallImpulse(ctx, 0.51);
    expect(b).toBe(a);
    expect(builds()).toBe(1);
    expect(getHallImpulse(ctx, 0.6)).not.toBe(a);
    expect(getRumbleImpulse(ctx, 0.5)).not.toBe(a);
    expect(builds()).toBe(3);
    const other = fakeCtx(44100);
    expect(getHallImpulse(other.ctx, 0.5)).not.toBe(a);
    expect(irSizeBucket(0.51)).toBeCloseTo(0.5, 9);
    expect(irSizeBucket(Number.NaN)).toBe(0);
  });

  it('debounces live IR swaps and crossfades into the new one', () => {
    vi.useFakeTimers();
    const { ctx, convolvers } = fakeCtx();
    const xf = createCrossfadeConvolver(ctx);
    const small = getHallImpulse(ctx, 0.2);
    xf.setBuffer(small);
    expect(convolvers.every((c) => c.buffer === small)).toBe(true);

    // A knob drag: many sizes in a row, only the last one is swapped in.
    xf.setBuffer(getHallImpulse(ctx, 0.4));
    xf.setBuffer(getHallImpulse(ctx, 0.6));
    const big = getHallImpulse(ctx, 0.8);
    xf.setBuffer(big);
    expect(convolvers.some((c) => c.buffer === big)).toBe(false);
    vi.advanceTimersByTime(IR_SWAP_DEBOUNCE_MS + 1);
    expect(convolvers.filter((c) => c.buffer === big)).toHaveLength(1);
    expect(convolvers.filter((c) => c.buffer === small)).toHaveLength(1);
    xf.dispose();
  });

  it('sets IRs at once in an offline render', () => {
    const { ctx, convolvers } = fakeCtx(48000, false);
    const xf = createCrossfadeConvolver(ctx);
    xf.setBuffer(getHallImpulse(ctx, 0.2));
    const big = getHallImpulse(ctx, 0.9);
    xf.setBuffer(big);
    expect(convolvers.every((c) => c.buffer === big)).toBe(true);
    expect(IR_SWAP_CROSSFADE_SEC).toBeGreaterThan(0);
  });
});

describe('stage gates and tails', () => {
  it('holds the tail release between 400 and 600 ms', () => {
    expect(tailReleaseSec(134)).toBeCloseTo(60 / 134, 9);
    expect(tailReleaseSec(90)).toBe(TAIL_RELEASE_MAX_SEC);
    expect(tailReleaseSec(200)).toBe(TAIL_RELEASE_MIN_SEC);
    expect(tailReleaseSec(Number.NaN)).toBe(TAIL_RELEASE_MAX_SEC);
  });

  it('finds tail FX and everything they feed', () => {
    const types = new Map([
      ['hall', 'hallSpace'],
      ['chop', 'driveChop'],
      ['riser', 'filterRiser'],
    ]);
    const carriers = findTailCarriers(types, [{ source: 'hall', target: 'chop' }]);
    expect([...carriers].sort()).toEqual(['chop', 'hall']);
  });

  it('closes a tail gate slowly and opens every gate fast', () => {
    const bank = createStageGateBank();
    const tail = new FakeGain() as unknown as GainNode;
    const dry = new FakeGain() as unknown as GainNode;
    bank.add('tail', tail, new Set(['main']), 'main', 0.5);
    bank.add('dry', dry, new Set(['break']), 'main');
    bank.setActive('break', 10);
    const lastRamp = (g: GainNode) =>
      (g.gain as unknown as FakeParam).events.filter((e) => e.method === 'ramp').at(-1);
    expect(lastRamp(tail)).toEqual({ method: 'ramp', value: 0, time: 10.5 });
    expect(lastRamp(dry)?.time).toBeCloseTo(10 + STAGE_CROSSFADE_SEC, 9);
  });
});

describe('starter rigs', () => {
  it('every rig with a BUILD plays a build snare roll in it', () => {
    const withBuild = STARTER_RIGS.filter((r) => r.id !== 'empty-guided');
    expect(withBuild.length).toBeGreaterThan(0);
    for (const entry of withBuild) {
      const doc = entry.build();
      const sounds = new Map(
        doc.nodes.filter((n): n is SoundNode => n.kind === 'sound').map((n) => [n.id, n]),
      );
      const buildPaths = analyzeTopology(doc).pathsByStage.build ?? [];
      const roll = buildPaths.some((p) => {
        const sound = p.soundNodeId ? sounds.get(p.soundNodeId) : undefined;
        return sound?.soundType === 'snare' && sound.params.autoBuildRoll === true;
      });
      expect(roll, entry.id).toBe(true);
    }
  });
});

describe('stage energy', () => {
  const voiceLines = (code: string, nodeId: string): string =>
    code.split('\n').filter((l) => l.includes(`_nodeId: '${nodeId}'`)).join('\n');

  /** The rigs set their mix on the faders; these checks are about the Stage gain alone. */
  const atUnity = (doc: PatchDocument): PatchDocument => ({
    ...doc,
    nodes: doc.nodes.map((n) => (n.kind === 'sound' ? ({ ...n, level: undefined } as typeof n) : n)),
  });

  it('BUILD drops its voices and thins the kick, but not the build roll', () => {
    const code = compileStageForLive(atUnity(rig('berlin-warehouse')), 'build').code;
    const kick = voiceLines(code, 'kick-main');
    expect(kick).toContain('.hpf(200)');
    expect(kick).toContain('.velocity(0.35)');
    expect(voiceLines(code, 'roll-main')).not.toContain('.velocity(');
  });

  it('BREAK dips its voices and MAIN plays them as they are', () => {
    const doc = atUnity(rig('berlin-warehouse'));
    expect(compileStageForLive(doc, 'break').code).toContain('.velocity(0.65)');
    expect(compileStageForLive(doc, 'main').code).not.toContain('.velocity(');
  });
});

describe('AudioContext state watcher', () => {
  it('reports state changes and resumes a suspended context while playing', async () => {
    const listeners = new Map<string, () => void>();
    const ctx = {
      state: 'running',
      resume: vi.fn(async () => {
        ctx.state = 'running';
        listeners.get('statechange')?.();
      }),
      addEventListener: (type: string, cb: () => void) => listeners.set(type, cb),
      removeEventListener: (type: string) => listeners.delete(type),
    };
    let playing = true;
    const watcher = createContextStateWatcher({ shouldRun: () => playing });
    const seen: LiveContextState[] = [];
    watcher.subscribe((s) => seen.push(s));
    watcher.attach(ctx as unknown as AudioContext);

    ctx.state = 'suspended';
    listeners.get('statechange')?.();
    await Promise.resolve();
    expect(ctx.resume).toHaveBeenCalledTimes(1);
    expect(seen).toEqual(['none', 'running', 'suspended', 'running']);

    playing = false;
    ctx.state = 'interrupted';
    listeners.get('statechange')?.();
    expect(ctx.resume).toHaveBeenCalledTimes(1);
    expect(watcher.getState()).toBe('interrupted');

    watcher.dispose();
    expect(listeners.has('statechange')).toBe(false);
  });
});
