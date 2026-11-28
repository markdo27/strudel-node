import type { LiveVisualFrame } from '../../audio/live-engine';
import type { StudioNode } from '../../model/schema';
import { usePatchStore } from '../../store/usePatchStore';

/**
 * The ONE place the UI touches a track's volume and its meter. The audio side adds an optional
 * `level` (dB) on sound nodes and per-sound meter levels in the visual frame; until both land,
 * every read here falls back safely: a missing level reads as 0, a missing meter reads as null.
 */

export const LEVEL_MIN_DB = -24;
export const LEVEL_MAX_DB = 6;
export const LEVEL_DEFAULT_DB = 0;
export const LEVEL_STEP_DB = 0.5;
/** Quietest level the meter still shows; anything below reads as an empty bar. */
const METER_FLOOR_DB = -48;
/** Frame fields that may carry per-sound meter levels, keyed by sound node id. */
const METER_FIELDS = ['soundLevels', 'trackLevels', 'nodeLevels', 'voiceLevels'] as const;

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function clampLevelDb(db: number): number {
  if (!Number.isFinite(db)) return LEVEL_DEFAULT_DB;
  return Math.min(LEVEL_MAX_DB, Math.max(LEVEL_MIN_DB, Math.round(db / LEVEL_STEP_DB) * LEVEL_STEP_DB));
}

/** The track's volume in dB: `node.level`, else `node.params.level`, else 0. */
export function readLevelDb(node: StudioNode | undefined): number {
  if (!node || node.kind !== 'sound') return LEVEL_DEFAULT_DB;
  const top = finiteNumber((node as unknown as Record<string, unknown>).level);
  const param = finiteNumber((node.params as unknown as Record<string, unknown>).level);
  return clampLevelDb(top ?? param ?? LEVEL_DEFAULT_DB);
}

/** Writes `params.level` through the store's generic `updateNodeParams` action. */
export function writeLevelDb(nodeId: string, db: number, recordHistory: boolean): void {
  usePatchStore.getState().updateNodeParams(nodeId, { level: clampLevelDb(db) }, recordHistory);
}

/** "+2.5 dB", "0.0 dB", "-6.0 dB": the fader's readout. */
export function formatLevelDb(db: number): string {
  const value = clampLevelDb(db);
  return `${value > 0 ? '+' : ''}${value.toFixed(1)} dB`;
}

/** 0..1 position of a level on the fader. */
export function levelToFraction(db: number): number {
  return (clampLevelDb(db) - LEVEL_MIN_DB) / (LEVEL_MAX_DB - LEVEL_MIN_DB);
}

function peakOf(value: unknown): number | null {
  const direct = finiteNumber(value);
  if (direct !== null) return direct;
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const peak = finiteNumber(record.peak);
  if (peak !== null) return peak;
  const left = finiteNumber(record.peakL);
  const right = finiteNumber(record.peakR);
  return left === null && right === null ? null : Math.max(left ?? 0, right ?? 0);
}

/** Linear peak (0..1) of one sound in this frame, or null when the frame carries no meter for it. */
export function readMeterPeak(frame: LiveVisualFrame | null, nodeId: string): number | null {
  if (!frame) return null;
  const record = frame as unknown as Record<string, unknown>;
  for (const field of METER_FIELDS) {
    const levels = record[field];
    if (!levels || typeof levels !== 'object') continue;
    const peak = peakOf((levels as Record<string, unknown>)[nodeId]);
    if (peak !== null) return Math.max(0, peak);
  }
  return null;
}

/** 0..1 height of the meter bar for a linear peak, on a dB scale so quiet sounds still show. */
export function meterFraction(peak: number): number {
  if (!(peak > 0)) return 0;
  const db = 20 * Math.log10(peak);
  return Math.min(1, Math.max(0, (db - METER_FLOOR_DB) / -METER_FLOOR_DB));
}
