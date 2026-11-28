// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Per-sound volume. `SoundNode.level` is an optional dB trim: absent (old saves, share links)
 * means 0 dB, so documents from before the field existed load and sound unchanged.
 */
export const SOUND_LEVEL_MIN_DB = -24;
export const SOUND_LEVEL_MAX_DB = 6;
export const SOUND_LEVEL_DEFAULT_DB = 0;

export function isValidSoundLevel(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= SOUND_LEVEL_MIN_DB && value <= SOUND_LEVEL_MAX_DB;
}

/** Clamp to -24..+6 dB, rounded to 0.1 dB. Non-numbers fall back to 0 dB. */
export function clampSoundLevel(db: number): number {
  if (!Number.isFinite(db)) return SOUND_LEVEL_DEFAULT_DB;
  const clamped = Math.min(SOUND_LEVEL_MAX_DB, Math.max(SOUND_LEVEL_MIN_DB, db));
  const rounded = Math.round(clamped * 10) / 10;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/** Linear gain for a stored level. Missing or invalid levels play at unity. */
export function soundLevelGain(level: number | undefined): number {
  if (!isValidSoundLevel(level)) return 1;
  return Math.pow(10, level / 20);
}
