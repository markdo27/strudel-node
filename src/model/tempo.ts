/** Every tempo the studio accepts, for typed values, the +/- buttons and imported sets. */
export const BPM_MIN = 40;
export const BPM_MAX = 240;

/** The design spec's sweet spot for warehouse techno. A hint only, never a limit. */
export const BPM_SUGGESTED_MIN = 110;
export const BPM_SUGGESTED_MAX = 155;

export function clampBpm(value: number): number {
  return Math.max(BPM_MIN, Math.min(BPM_MAX, value));
}

/** One press of +/-: a whole BPM away from the current tempo, never a jump. */
export function stepBpm(current: number, delta: number): number {
  return clampBpm(Math.round(current) + delta);
}
