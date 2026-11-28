// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Stage gates: GainNodes that open for a set of Stages and close for the rest.
 *
 * Opening is always a short crossfade. Closing is short too, unless the gate carries an FX tail
 * (reverb, echoes, sub rumble): then it releases over about one beat, so the tail rings out
 * instead of being cut. The FX inputs are gated with short ramps, so nothing new enters a
 * tail while it fades.
 */

export const STAGE_CROSSFADE_SEC = 0.008;
export const TAIL_RELEASE_MIN_SEC = 0.4;
export const TAIL_RELEASE_MAX_SEC = 0.6;

/** Tail release time: one beat, held between 400 and 600 ms. */
export function tailReleaseSec(bpm: number): number {
  const beat = Number.isFinite(bpm) && bpm > 0 ? 60 / bpm : TAIL_RELEASE_MAX_SEC;
  return Math.min(TAIL_RELEASE_MAX_SEC, Math.max(TAIL_RELEASE_MIN_SEC, beat));
}

/** One scheduled gate move: hold `from` until `at`, then ramp to `to` over `dur` seconds. */
export interface GateRamp {
  readonly at: number;
  readonly from: number;
  readonly to: number;
  readonly dur: number;
}

export const holdRamp = (value: number): GateRamp => ({ at: -Infinity, from: value, to: value, dur: 0 });

export const rampValueAt = (ramp: GateRamp, t: number): number => {
  if (t <= ramp.at) return ramp.from;
  if (ramp.dur <= 0 || t >= ramp.at + ramp.dur) return ramp.to;
  return ramp.from + (ramp.to - ramp.from) * ((t - ramp.at) / ramp.dur);
};

/**
 * The ramp that survives `cancelScheduledValues(t)` and decides the value from t on:
 * the latest one starting strictly before t.
 */
export const rampGoverningAt = (ramps: readonly GateRamp[], t: number): GateRamp | undefined =>
  ramps.filter((r) => r.at < t).at(-1);

interface GateEntry {
  readonly gain: GainNode;
  readonly stages: ReadonlySet<string>;
  readonly releaseSec: number;
  ramps: readonly GateRamp[];
}

export interface StageGateBank {
  /** Register a gate and set its starting value for the given active Stage. */
  add(
    key: string,
    gain: GainNode,
    stages: ReadonlySet<string>,
    activeStageId: string,
    releaseSec?: number,
  ): GainNode;
  get(key: string): GainNode | undefined;
  /** Move every gate toward the given Stage at time t. */
  setActive(stageId: string, t: number): void;
  /** Hard-set every gate for the given Stage at time t (start of an offline render). */
  resetAt(stageId: string, t: number): void;
  readonly size: number;
  /** Disconnect and forget every gate. */
  clear(): void;
}

function safeDisconnect(node: AudioNode): void {
  try {
    node.disconnect();
  } catch {
    // Already disconnected
  }
}

export function createStageGateBank(): StageGateBank {
  const entries = new Map<string, GateEntry>();

  const moveGate = (entry: GateEntry, stageId: string, t: number): void => {
    const target = entry.stages.has(stageId) ? 1 : 0;
    const param = entry.gain.gain;
    const governing = rampGoverningAt(entry.ramps, t);
    const startVal = governing ? rampValueAt(governing, t) : param.value;
    const midRamp = governing !== undefined && governing.dur > 0 && t < governing.at + governing.dur;
    const dur = target < startVal ? entry.releaseSec : STAGE_CROSSFADE_SEC;

    param.cancelScheduledValues(t);
    // Cancelling drops the end point of a ramp still in progress, which would hold the old
    // start value until t. Re-draw the ramp up to t so the move starts from what is playing.
    if (midRamp) param.linearRampToValueAtTime(startVal, t);
    param.setValueAtTime(startVal, t);
    param.linearRampToValueAtTime(target, t + dur);
    const next: GateRamp = { at: t, from: startVal, to: target, dur };
    entry.ramps = governing ? [governing, next] : [next];
  };

  return {
    add(key, gain, stages, activeStageId, releaseSec = STAGE_CROSSFADE_SEC): GainNode {
      const initial = stages.has(activeStageId) ? 1 : 0;
      gain.gain.value = initial;
      entries.set(key, {
        gain,
        stages,
        releaseSec: Math.max(STAGE_CROSSFADE_SEC, releaseSec),
        ramps: [holdRamp(initial)],
      });
      return gain;
    },
    get(key) {
      return entries.get(key)?.gain;
    },
    setActive(stageId, t) {
      for (const entry of entries.values()) moveGate(entry, stageId, t);
    },
    resetAt(stageId, t) {
      for (const entry of entries.values()) {
        const initial = entry.stages.has(stageId) ? 1 : 0;
        entry.gain.gain.setValueAtTime(initial, t);
        entry.ramps = [holdRamp(initial)];
      }
    },
    get size() {
      return entries.size;
    },
    clear() {
      for (const entry of entries.values()) safeDisconnect(entry.gain);
      entries.clear();
    },
  };
}

/** FX types whose output keeps sounding after their input stops. */
const TAIL_FX_TYPES: ReadonlySet<string> = new Set(['hallSpace', 'tapeDelay', 'rumble']);

/**
 * Which FX carry a tail at their output: a tail FX itself, or any FX fed (through FX to FX
 * cables) by one. A Filter Riser with no tail upstream closes fast, so its own noise stops on time.
 */
export function findTailCarriers(
  fxTypes: ReadonlyMap<string, string>,
  fxLinks: Iterable<{ source: string; target: string }>,
): ReadonlySet<string> {
  const upstream = new Map<string, string[]>();
  for (const { source, target } of fxLinks) {
    if (!fxTypes.has(source) || !fxTypes.has(target)) continue;
    const list = upstream.get(target) ?? [];
    upstream.set(target, [...list, source]);
  }
  const memo = new Map<string, boolean>();
  const carries = (fxId: string, visiting: ReadonlySet<string>): boolean => {
    const known = memo.get(fxId);
    if (known !== undefined) return known;
    if (visiting.has(fxId)) return false;
    const nextVisiting = new Set(visiting).add(fxId);
    const result =
      TAIL_FX_TYPES.has(fxTypes.get(fxId) ?? '') ||
      (upstream.get(fxId) ?? []).some((src) => carries(src, nextVisiting));
    memo.set(fxId, result);
    return result;
  };
  const out = new Set<string>();
  for (const fxId of fxTypes.keys()) {
    if (carries(fxId, new Set())) out.add(fxId);
  }
  return out;
}
