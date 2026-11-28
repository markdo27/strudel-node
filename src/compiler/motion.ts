// SPDX-License-Identifier: AGPL-3.0-or-later

import type { SnareParams } from '../model/schema';
import { clamp, fmt } from './voice-utils';

/**
 * Slow movement and stereo placement. Sweeps run over 16 bars (`.slow(16)`) so a MAIN section
 * never repeats bar for bar; they are continuous signals, so live and export read the same value
 * at the same bar. Only voices above the bass get a pan: kick, sub bass and the 303 stay centred
 * and everything under 150 Hz stays mono.
 */
export const EVOLUTION_CYCLES = 16;

/** Pads, stabs and their echoes never carry content under this into the stereo field. */
export const STEREO_FLOOR_HZ = 150;

/** Left/right placement per 16th: neighbours alternate so a straight 16th hat walks the field. */
const PAN_SIDES_16 = [-1, 1, 1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, -1, -1, 1] as const;
const HAT_MAX_WIDTH = 0.48;
const HAT_WIDTH_PER_DRIFT = 1.1;

/** Fixed width per snare kind: claps stay near the centre, rims and metal sit out wide. */
const SNARE_WIDTH: Record<SnareParams['soundKind'], number> = {
  clap909: 0.2,
  indSnare: 0.1,
  rim: 0.42,
  metal: 0.44,
};

/** Pan row for a step grid: 0 is hard left, 0.5 centre, 1 hard right. */
export function panRowMini(gridLength: number, width: number, offset = 0): string {
  const w = clamp(width, 0, 0.5);
  return Array.from({ length: gridLength }, (_, i) =>
    fmt(clamp(0.5 + PAN_SIDES_16[(i + offset) % PAN_SIDES_16.length] * w, 0, 1)),
  ).join(' ');
}

export function hatPanWidth(stereoDrift: number): number {
  return clamp(clamp(stereoDrift, 0, 1) * HAT_WIDTH_PER_DRIFT, 0, HAT_MAX_WIDTH);
}

export function snarePanWidth(kind: SnareParams['soundKind']): number {
  return SNARE_WIDTH[kind] ?? 0;
}

/**
 * 303 cutoff sweep. Starts closed, opens to its peak at bar 8 and closes again by bar 16, on
 * top of the per-note envelope. Resonance drifts against it, capped below self-oscillation.
 */
export function acidSweepChain(baseCutoffHz: number, baseQ: number): string {
  const lo = Math.max(120, baseCutoffHz * 0.55);
  const hi = Math.min(5200, baseCutoffHz * 2.4);
  const qLo = Math.max(0.5, baseQ * 0.8);
  const qHi = Math.min(16, Math.max(qLo + 0.5, baseQ * 1.35));
  return (
    `.lpf(cosine.range(${fmt(hi)}, ${fmt(lo)}).slow(${EVOLUTION_CYCLES}))` +
    `.lpq(sine.range(${fmt(qLo)}, ${fmt(qHi)}).slow(${EVOLUTION_CYCLES}))`
  );
}

/** Hats open and close slowly over 16 bars. */
export function hatDecayDrift(decaySec: number): string {
  const lo = Math.max(0.03, decaySec * 0.75);
  const hi = Math.min(0.6, decaySec * 1.6);
  return `.decay(sine.range(${fmt(lo)}, ${fmt(hi)}).slow(${EVOLUTION_CYCLES}))`;
}

/** Pad filter drift over 16 bars, starting halfway up the range. */
export function padFilterDrift(lpfBaseHz: number, motion: number): string {
  const m = clamp(motion, 0, 1);
  const lo = Math.max(120, lpfBaseHz * (1 - m * 0.35));
  const hi = Math.min(12000, lpfBaseHz * (1 + m * 0.45));
  return `.lpf(sine.range(${fmt(lo)}, ${fmt(hi)}).slow(${EVOLUTION_CYCLES}))`;
}

/**
 * MAIN phrasing. A one-bar loop under a kick repeats sample for sample, so in MAIN the 303
 * answers itself (`.iter(2)`: the two half bars swap every other bar) and the sub bass turns its
 * notes a beat per bar (`.iter(4)`). Both rotate by whole beats, so every note keeps its place
 * on the grid against the kick; only the order of the notes moves. Cycles count from the Stage
 * start in live and export alike.
 */
export function mainPhraseRotation(soundType: 'acid303' | 'subBass', stageKind: string | undefined): string {
  if (stageKind !== 'main') return '';
  return soundType === 'acid303' ? '.iter(2)' : '.iter(4)';
}

const METAL_SPEED_DRIFT = 0.025;

/** Metal hits slowly detune (+/-2.5% over 16 bars) so the clang never rings the same twice. */
export function snareSpeedChain(kind: SnareParams['soundKind'], speed: number): string {
  if (kind !== 'metal') return `.speed(${fmt(speed)})`;
  const lo = fmt(speed * (1 - METAL_SPEED_DRIFT));
  const hi = fmt(speed * (1 + METAL_SPEED_DRIFT));
  return `.speed(sine.range(${lo}, ${hi}).slow(${EVOLUTION_CYCLES}))`;
}
