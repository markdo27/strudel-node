// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Per-sound activity for the node cards: a trigger pulse (the existing blink) and a peak
 * meter. Both come from the hits the scheduler sends to superdough, not from measured audio:
 * each hit carries its scheduled level (gain x velocity, which includes the stage gain and
 * the sound's dB fader), and lights up when the AudioContext clock reaches its fire time.
 *
 * Fixed-size typed buffers per sound and two reused records keep the 60 fps path free of
 * per-frame allocations.
 */

/** Pending hits remembered per sound. Older ones are dropped when the buffer is full. */
const HITS_PER_SOUND = 32;
/** A hit counts as "now" this far ahead of the clock (one frame of slack). */
const FIRE_SLACK_SEC = 0.015;
/** The trigger pulse falls linearly from 1 to 0 over this time. */
export const PULSE_DECAY_SEC = 0.22;
/** The peak meter falls exponentially with this time constant. */
export const LEVEL_DECAY_TAU_SEC = 0.3;
const FLOOR = 0.001;

interface PendingHits {
  readonly times: Float64Array;
  readonly levels: Float32Array;
  count: number;
}

export interface VoiceMeters {
  /** Remember a scheduled hit. `level01` is clamped to 0..1. */
  recordHit(nodeId: string, fireTime: number, level01: number): void;
  /** Fire due hits and decay pulses and meters. `dt` is seconds since the last update. */
  update(nowSec: number, dt: number): void;
  /** Live record of trigger pulses (0..1). Keys vanish once a pulse has faded. */
  readonly pulses: Readonly<Record<string, number>>;
  /** Live record of peak levels (0..1, decaying). Keys stay at 0 once a sound has played. */
  readonly levels: Readonly<Record<string, number>>;
  clear(): void;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return value >= 1 ? 1 : value;
}

export function createVoiceMeters(): VoiceMeters {
  const pending = new Map<string, PendingHits>();
  const pulses: Record<string, number> = {};
  const levels: Record<string, number> = {};

  const bufferFor = (nodeId: string): PendingHits => {
    let buf = pending.get(nodeId);
    if (!buf) {
      buf = { times: new Float64Array(HITS_PER_SOUND), levels: new Float32Array(HITS_PER_SOUND), count: 0 };
      pending.set(nodeId, buf);
    }
    return buf;
  };

  const recordHit = (nodeId: string, fireTime: number, level01: number): void => {
    const buf = bufferFor(nodeId);
    if (buf.count === HITS_PER_SOUND) {
      buf.times.copyWithin(0, 1);
      buf.levels.copyWithin(0, 1);
      buf.count -= 1;
    }
    buf.times[buf.count] = fireTime;
    buf.levels[buf.count] = clamp01(level01);
    buf.count += 1;
  };

  /** Consume due hits in place; returns the loudest one, or -1 when nothing fired. */
  const fireDueHits = (buf: PendingHits, nowSec: number): number => {
    let loudest = -1;
    let kept = 0;
    for (let i = 0; i < buf.count; i += 1) {
      if (buf.times[i] <= nowSec + FIRE_SLACK_SEC) {
        if (buf.levels[i] > loudest) loudest = buf.levels[i];
        continue;
      }
      buf.times[kept] = buf.times[i];
      buf.levels[kept] = buf.levels[i];
      kept += 1;
    }
    buf.count = kept;
    return loudest;
  };

  const update = (nowSec: number, dt: number): void => {
    const step = Math.max(0, dt);
    const pulseDrop = step / PULSE_DECAY_SEC;
    const levelKeep = Math.exp(-step / LEVEL_DECAY_TAU_SEC);

    for (const nodeId in pulses) {
      const next = pulses[nodeId] - pulseDrop;
      if (next <= FLOOR) delete pulses[nodeId];
      else pulses[nodeId] = next;
    }
    for (const nodeId in levels) {
      const next = levels[nodeId] * levelKeep;
      levels[nodeId] = next <= FLOOR ? 0 : next;
    }
    for (const [nodeId, buf] of pending) {
      if (buf.count === 0) continue;
      const loudest = fireDueHits(buf, nowSec);
      if (loudest < 0) continue;
      pulses[nodeId] = 1;
      levels[nodeId] = Math.max(levels[nodeId] ?? 0, loudest);
    }
  };

  const clear = (): void => {
    pending.clear();
    for (const key in pulses) delete pulses[key];
    for (const key in levels) delete levels[key];
  };

  return { recordHit, update, pulses, levels, clear };
}

/**
 * Hit level for the meter: the scheduled gain x velocity against a typical full-scale hit
 * of that sound type, so a sound at its preset level reads near the top of the meter.
 */
const FULL_SCALE_GAIN: Record<string, number> = {
  kick: 0.65,
  hihat: 1.7,
  snare: 1.6,
  acid303: 1,
  subBass: 1,
  darkPad: 0.6,
};

export function hitLevel01(soundType: string | undefined, value: Record<string, unknown> | undefined): number {
  const gain = typeof value?.gain === 'number' ? value.gain : 1;
  const velocity = typeof value?.velocity === 'number' ? value.velocity : 1;
  const ref = (soundType && FULL_SCALE_GAIN[soundType]) || 1;
  return clamp01((gain * velocity) / ref);
}

type LookupDoc = { readonly nodes: readonly { readonly id: string; readonly kind: string; readonly soundType?: string }[] };

/** nodeId -> soundType, rebuilt only when the document object changes (no per-hit search). */
export function createSoundTypeLookup(): (doc: LookupDoc | null, nodeId: string) => string | undefined {
  let cachedDoc: LookupDoc | null = null;
  const types = new Map<string, string>();
  return (doc, nodeId) => {
    if (!doc) return undefined;
    if (cachedDoc !== doc) {
      types.clear();
      for (const node of doc.nodes) if (node.kind === 'sound' && node.soundType) types.set(node.id, node.soundType);
      cachedDoc = doc;
    }
    return types.get(nodeId);
  };
}
