import type { CSSProperties } from 'react';
import type { MusicalRole, SoundNodeType, StudioNode } from '../model/schema';

/**
 * One muted colour per instrument role, so a sound reads the same on TRACKS and SOUND.
 * Yellow stays the app's own colour (play, focus, selection), so no role uses it.
 */
export type RoleKey = 'kick' | 'hats' | 'bass' | 'pad' | 'perc' | 'stab' | 'fx';

export interface RoleColor {
  /** Row dots, card accents and the card title bar. */
  dot: string;
  /** A switched-on cell: solid but desaturated, never neon. */
  fill: string;
  /** Text on the small dark chip that sits on a lit cell. */
  ink: string;
}

export const ROLE_COLORS: Readonly<Record<RoleKey, RoleColor>> = {
  kick: { dot: '#d6a25a', fill: '#8f6d3c', ink: '#f0d3a4' },
  hats: { dot: '#62b8c8', fill: '#3a7884', ink: '#ace0ea' },
  bass: { dot: '#de7f52', fill: '#975238', ink: '#f4b99c' },
  pad: { dot: '#54b39a', fill: '#2f7766', ink: '#a3dccb' },
  perc: { dot: '#9f8ee0', fill: '#6a5ca8', ink: '#d0c6f4' },
  stab: { dot: '#d687b2', fill: '#8c4f72', ink: '#f0c0da' },
  fx: { dot: '#8f8f99', fill: '#6a6a75', ink: '#d4d4da' },
};

/** The word a musician uses for each role. */
export const ROLE_WORDS: Readonly<Record<RoleKey, string>> = {
  kick: 'KICK',
  hats: 'HATS',
  bass: 'BASS',
  pad: 'PAD',
  perc: 'PERC',
  stab: 'STAB',
  fx: 'FX',
};

const ROLE_BY_MUSICAL_ROLE: Readonly<Record<MusicalRole, RoleKey>> = {
  pulse: 'kick',
  top: 'hats',
  perc: 'perc',
  bass: 'bass',
  space: 'pad',
};

const ROLE_BY_SOUND_TYPE: Readonly<Record<SoundNodeType, RoleKey>> = {
  kick: 'kick',
  hihat: 'hats',
  snare: 'perc',
  acid303: 'bass',
  subBass: 'bass',
  darkPad: 'pad',
};

/** The role of a musical role word, or of the 'fx' row kind on TRACKS. */
export function roleKeyForRole(role: MusicalRole | 'fx' | string | undefined): RoleKey {
  if (role === 'fx') return 'fx';
  return ROLE_BY_MUSICAL_ROLE[role as MusicalRole] ?? 'fx';
}

/** The role of a sound from its type, musical role and settings. A pad set to play stabs counts as a stab. */
export function roleKeyForSound(soundType: SoundNodeType, role: MusicalRole, params: unknown): RoleKey {
  const mode = params && typeof params === 'object' ? (params as Record<string, unknown>).mode : undefined;
  if (soundType === 'darkPad' && mode === 'warehouseStab') return 'stab';
  return ROLE_BY_MUSICAL_ROLE[role] ?? ROLE_BY_SOUND_TYPE[soundType] ?? 'fx';
}

/** The role of a card; FX, part and master cards are all 'fx'. */
export function roleKeyForNode(node: StudioNode | undefined): RoleKey {
  if (!node || node.kind !== 'sound') return 'fx';
  return roleKeyForSound(node.soundType, node.role, node.params);
}

/** CSS variables a row, cell or card reads its role colour from. */
export function roleStyle(key: RoleKey): CSSProperties {
  const color = ROLE_COLORS[key];
  return { '--role': color.dot, '--role-fill': color.fill, '--role-ink': color.ink } as CSSProperties;
}
