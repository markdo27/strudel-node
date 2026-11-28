import { STAGE_RECOMMENDED_ROLES, type StageBars, type StageKind } from '../../model/schema';

export const STAGE_BAR_OPTIONS: readonly StageBars[] = [4, 8, 16, 32];

/** Keeps a stage card at a fixed height: at most this many "+ role?" hints. */
export const MAX_MISSING_ROLE_HINTS = 2;

export const ENERGY_SEGMENTS = 5;

export interface StageRolePills {
  present: string[];
  missing: string[];
}

/**
 * Role pills for a stage card: roles already playing (recommended ones first),
 * then a few hints for recommended roles that are still missing.
 */
export function stageRolePills(
  stageKind: StageKind,
  presentRoles: ReadonlySet<string> | undefined,
): StageRolePills {
  const recommended: readonly string[] = STAGE_RECOMMENDED_ROLES[stageKind] ?? [];
  const playing = presentRoles ?? new Set<string>();
  const present = [
    ...recommended.filter((role) => playing.has(role)),
    ...Array.from(playing).filter((role) => !recommended.includes(role)),
  ];
  const missing = recommended.filter((role) => !playing.has(role)).slice(0, MAX_MISSING_ROLE_HINTS);
  return { present, missing };
}

/** Number of lit energy segments (0-5) for a topology energy score. */
export function energySegments(energy: number | undefined): number {
  if (energy === undefined || !Number.isFinite(energy)) return 0;
  return Math.max(0, Math.min(ENERGY_SEGMENTS, Math.round(energy)));
}

export function stageNumberLabel(order: number): string {
  return String(Math.max(1, order)).padStart(2, '0');
}
