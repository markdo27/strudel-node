// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Seeded noise and impulse responses for the Hall Space and Sub Rumble FX, plus a cache and a
 * crossfading convolver.
 *
 * Building a 4 second stereo hall IR is a few hundred thousand random numbers. A size knob drag
 * used to rebuild one on almost every move and drop it straight into the playing convolver,
 * which cuts the tail with a click. Now sizes snap to buckets, each bucket is built once per
 * AudioContext and sample rate, and the live hall swaps IRs with a short crossfade between two
 * convolvers after the knob settles.
 */

/** Size steps the IRs snap to. 21 buckets across 0..1. */
export const IR_SIZE_BUCKET = 0.05;
/** Wait this long after the last size change before swapping the live IR. */
export const IR_SWAP_DEBOUNCE_MS = 120;
/** Crossfade time between the old and the new IR. */
export const IR_SWAP_CROSSFADE_SEC = 0.08;

const clamp01 = (value: number): number => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);

export function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Snap a 0..1 size to its bucket value. */
export function irSizeBucket(size: number): number {
  return Math.round(clamp01(size) / IR_SIZE_BUCKET) * IR_SIZE_BUCKET;
}

export function buildWhiteNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const sampleRate = ctx.sampleRate || 48000;
  const length = Math.max(256, Math.floor(sampleRate * 2));
  const buffer = ctx.createBuffer(2, length, sampleRate);
  const rand = createMulberry32(0x4e4f4953);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      data[i] = rand() * 2 - 1;
    }
  }
  return buffer;
}

export function buildRumbleImpulseBuffer(ctx: BaseAudioContext, roomSize: number): AudioBuffer {
  const sampleRate = ctx.sampleRate || 48000;
  const durationSec = 0.25 + clamp01(roomSize) * 0.85;
  const length = Math.max(256, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(2, length, sampleRate);
  const rand = createMulberry32(0x52554d42);
  const attackSamples = Math.max(1, Math.floor(sampleRate * 0.02));

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      const env = i < attackSamples ? i / attackSamples : Math.exp((-5.2 * (i - attackSamples)) / length);
      data[i] = (rand() * 2 - 1) * env * 0.35;
    }
  }
  return buffer;
}

export function buildHallImpulseBuffer(ctx: BaseAudioContext, size: number): AudioBuffer {
  const sampleRate = ctx.sampleRate || 48000;
  const durationSec = 0.6 + clamp01(size) * 3.4;
  const length = Math.max(512, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(2, length, sampleRate);
  const rand = createMulberry32(0x48414c4c);
  const preDelaySamples = Math.max(1, Math.floor(sampleRate * 0.012));

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = preDelaySamples; i < length; i++) {
      const decay = Math.exp((-6.0 * (i - preDelaySamples)) / (length - preDelaySamples));
      const fadeIn = Math.min(1, (i - preDelaySamples) / Math.max(1, sampleRate * 0.015));
      data[i] = (rand() * 2 - 1) * decay * fadeIn * 0.25;
    }
  }
  return buffer;
}

type IrKind = 'hall' | 'rumble';
const irCache = new WeakMap<BaseAudioContext, Map<string, AudioBuffer>>();

function cachedImpulse(
  ctx: BaseAudioContext,
  kind: IrKind,
  size: number,
  build: (c: BaseAudioContext, s: number) => AudioBuffer,
): AudioBuffer {
  const bucket = irSizeBucket(size);
  const key = `${kind}|${ctx.sampleRate || 48000}|${bucket.toFixed(2)}`;
  const perCtx = irCache.get(ctx) ?? new Map<string, AudioBuffer>();
  irCache.set(ctx, perCtx);
  const hit = perCtx.get(key);
  if (hit) return hit;
  const built = build(ctx, bucket);
  perCtx.set(key, built);
  return built;
}

/** Hall IR for the size bucket, built once per context and sample rate. */
export const getHallImpulse = (ctx: BaseAudioContext, size: number): AudioBuffer =>
  cachedImpulse(ctx, 'hall', size, buildHallImpulseBuffer);

/** Sub Rumble IR for the room size bucket, built once per context and sample rate. */
export const getRumbleImpulse = (ctx: BaseAudioContext, roomSize: number): AudioBuffer =>
  cachedImpulse(ctx, 'rumble', roomSize, buildRumbleImpulseBuffer);

export interface CrossfadeConvolver {
  readonly input: AudioNode;
  readonly output: AudioNode;
  /**
   * Use this IR. The first call, or `immediate`, sets it at once. Later calls wait for the
   * debounce, then crossfade from the playing IR so its tail is not cut.
   */
  setBuffer(buffer: AudioBuffer, immediate?: boolean): void;
  dispose(): void;
}

function safeDisconnect(node: AudioNode): void {
  try {
    node.disconnect();
  } catch {
    // Already disconnected
  }
}

/** Two convolvers behind gains; only one is heard except during a swap. */
export function createCrossfadeConvolver(ctx: BaseAudioContext): CrossfadeConvolver {
  const input = ctx.createGain();
  const output = ctx.createGain();
  const slots = [0, 1].map(() => {
    const convolver = ctx.createConvolver();
    const gain = ctx.createGain();
    input.connect(convolver);
    convolver.connect(gain);
    gain.connect(output);
    return { convolver, gain };
  });
  slots[1].gain.gain.value = 0;

  // An offline render has no wall clock to debounce against; it always sets IRs at once.
  const realtime = typeof (ctx as Partial<AudioContext>).close === 'function';
  let active = 0;
  let current: AudioBuffer | null = null;
  let pending: AudioBuffer | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const swap = (): void => {
    timer = null;
    const next = pending;
    pending = null;
    if (!next || next === current) return;
    const from = slots[active];
    const to = slots[1 - active];
    const t = ctx.currentTime || 0;
    to.convolver.buffer = next;
    from.gain.gain.cancelScheduledValues(t);
    from.gain.gain.setValueAtTime(1, t);
    from.gain.gain.linearRampToValueAtTime(0, t + IR_SWAP_CROSSFADE_SEC);
    to.gain.gain.cancelScheduledValues(t);
    to.gain.gain.setValueAtTime(0, t);
    to.gain.gain.linearRampToValueAtTime(1, t + IR_SWAP_CROSSFADE_SEC);
    active = 1 - active;
    current = next;
  };

  return {
    input,
    output,
    setBuffer(buffer, immediate = false) {
      if (buffer === current && !timer) return;
      if (immediate || !realtime || current === null) {
        if (timer) clearTimeout(timer);
        timer = null;
        pending = null;
        // Both slots hold the IR, so a later swap always starts from a loaded convolver.
        for (const slot of slots) slot.convolver.buffer = buffer;
        current = buffer;
        return;
      }
      pending = buffer;
      if (timer) clearTimeout(timer);
      timer = setTimeout(swap, IR_SWAP_DEBOUNCE_MS);
    },
    dispose() {
      if (timer) clearTimeout(timer);
      timer = null;
      pending = null;
      safeDisconnect(input);
      for (const slot of slots) {
        safeDisconnect(slot.convolver);
        safeDisconnect(slot.gain);
      }
      safeDisconnect(output);
    },
  };
}
