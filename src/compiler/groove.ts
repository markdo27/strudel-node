// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Groove helpers. Every choice here (humanized velocity, ghost notes, fills) is made at compile
 * time from the sound id, bar and step. Nothing calls random() while playing, so the live
 * engine and the offline export play exactly the same notes at the same levels.
 *
 * Per-bar variation is written as a mini-notation alternation, `"<[bar 1] [bar 2] ...>"`, which
 * steps one row per cycle (one bar). Live playback shifts the stage pattern with `.late(entry)`
 * and the export queries each section from cycle 0, so row 1 always lands on the stage's bar 1.
 */

/** Hat velocity humanize: each hit lands within +/-12% of its programmed level. */
export const HAT_HUMANIZE_DEPTH = 0.12;
/** A fill closes every 8-bar phrase. Shorter stages fall back to 4 bars or their own length. */
export const FILL_PERIOD_BARS = 8;
const SHORT_FILL_PERIOD_BARS = 4;

/** Deterministic 0..1 hash of (seed, bar, step). FNV-1a with a final avalanche. */
export function hash01(seed: string, bar: number, step: number): number {
  const text = `${seed}|${bar}|${step}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Level multiplier in [1 - depth, 1 + depth], fixed for a given sound, bar and step. */
export function humanizeFactor(seed: string, bar: number, step: number, depth = HAT_HUMANIZE_DEPTH): number {
  return 1 + (hash01(seed, bar, step) * 2 - 1) * depth;
}

/**
 * Bars in one groove phrase. The fill plays on the last bar of each phrase. The phrase always
 * divides the stage length so the pattern restarts cleanly with the stage; 0 means the stage is
 * too short for a fill.
 */
export function fillPeriodBars(stageBars: number): number {
  const bars = Math.max(1, Math.round(Number.isFinite(stageBars) ? stageBars : 1));
  if (bars % FILL_PERIOD_BARS === 0) return FILL_PERIOD_BARS;
  if (bars % SHORT_FILL_PERIOD_BARS === 0) return SHORT_FILL_PERIOD_BARS;
  return bars >= SHORT_FILL_PERIOD_BARS ? bars : 0;
}

/** Number of distinct bar rows a voice cycles through. */
export function grooveRowCount(stageBars: number): number {
  return Math.max(1, fillPeriodBars(stageBars));
}

export function isFillBar(bar: number, period: number): boolean {
  return period > 0 && bar === period - 1;
}

/** Fill hits sit on the last beat: step 14 of 16 (scaled for other grid lengths). */
export function fillStep(gridLength: number): number {
  return Math.max(0, gridLength - 2);
}

/**
 * Mini-notation for per-bar rows. Equal neighbouring rows are folded with `!n`, and a voice whose
 * rows are all equal compiles to a plain single-bar sequence, as before.
 */
export function barRowsMini(rows: readonly (readonly string[])[]): string {
  const joined = rows.map((row) => row.join(' '));
  if (joined.length === 0) return '~';
  if (joined.every((row) => row === joined[0])) return joined[0];
  const parts: string[] = [];
  let i = 0;
  while (i < joined.length) {
    let run = 1;
    while (i + run < joined.length && joined[i + run] === joined[i]) run += 1;
    parts.push(run > 1 ? `[${joined[i]}]!${run}` : `[${joined[i]}]`);
    i += run;
  }
  return `<${parts.join(' ')}>`;
}

/** Builds one token row per bar with `cell(bar, step)` and folds them into mini-notation. */
export function buildBarRows(
  rowCount: number,
  gridLength: number,
  cell: (bar: number, step: number) => string,
): string {
  const rows = Array.from({ length: Math.max(1, rowCount) }, (_, bar) =>
    Array.from({ length: gridLength }, (_, step) => cell(bar, step)),
  );
  return barRowsMini(rows);
}

/** Hats ghost on the 16th before each beat, plus a few hashed off-16ths. */
export function isHatGhostSlot(seed: string, bar: number, step: number): boolean {
  if (step % 4 === 3) return true;
  return step % 2 === 1 && hash01(`${seed}:ghost`, bar, step) < 0.2;
}

/** Snares ghost on the last 16th of beats 2 and 4. */
export function isSnareGhostSlot(step: number, gridLength: number): boolean {
  return gridLength >= 8 && (step === gridLength / 2 - 1 || step === gridLength - 1);
}
