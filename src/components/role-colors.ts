import type { CSSProperties } from 'react';
import type { MusicalRole, SoundNodeType, StudioNode } from '../model/schema';

/**
 * One muted colour per instrument role, so a sound reads the same on TRACKS and SOUND.
 * Yellow stays the app's own colour (play, focus, selection), so no role uses it.
 */
export type RoleKey = 'kick' | 'hats' | 'bass' | 'acid' | 'pad' | 'perc' | 'stab' | 'fx';

export interface RoleColor {
  /** Row dots, card accents and the card title bar. */
  dot: string;
  /** A switched-on cell: the role colour mixed 26% over the card grey. */
  fill: string;
  /** A playing cell: the same mix at 42%. */
  fillPlaying: string;
  /** Text on the small dark chip that sits on a lit cell. */
  ink: string;
}

export const ROLE_COLORS: Readonly<Record<RoleKey, RoleColor>> = {
  kick: { dot: '#e8705f', fill: '#4e2f2d', fillPlaying: '#6f3d38', ink: '#f6c3bb' },
  hats: { dot: '#52b9d3', fill: '#27424c', fillPlaying: '#305c69', ink: '#ace0ea' },
  bass: { dot: '#e8904f', fill: '#4e3729', fillPlaying: '#6f4a31', ink: '#f6c9a6' },
  acid: { dot: '#a3cf55', fill: '#3c482b', fillPlaying: '#526534', ink: '#d6eaae' },
  pad: { dot: '#4fb895', fill: '#26423b', fillPlaying: '#2f5b4f', ink: '#a3dccb' },
  perc: { dot: '#8a9cf5', fill: '#363a54', fillPlaying: '#484f77', ink: '#cbd3fa' },
  stab: { dot: '#c98be8', fill: '#463651', fillPlaying: '#624872', ink: '#e6c8f4' },
  fx: { dot: '#8e8e99', fill: '#37373c', fillPlaying: '#4a4a50', ink: '#d4d4da' },
};

/** The word a musician uses for each role. */
export const ROLE_WORDS: Readonly<Record<RoleKey, string>> = {
  kick: 'KICK',
  hats: 'HATS',
  bass: 'BASS',
  acid: 'ACID',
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
  acid303: 'acid',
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
  if (soundType === 'acid303') return 'acid';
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
  return {
    '--role': color.dot,
    '--role-fill': color.fill,
    '--role-fill-playing': color.fillPlaying,
    '--role-ink': color.ink,
  } as CSSProperties;
}
