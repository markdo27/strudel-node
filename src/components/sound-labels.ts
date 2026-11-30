/**
 * Words for the SOUND view: the part strip, FIT, the card captions and the master card.
 * Sentence case everywhere; the short uppercase state tags are 10px mono micro labels.
 */

export const SOUND_BAR_LABELS = {
  part: 'Part',
  partRegion: 'Part of the song you hear',
  partTitle: (part: string) => `Hear ${part}: cards that play there light up`,
  fit: 'Fit',
  fitTitle: 'Fit every card on screen, master included. Pinch or Ctrl+scroll to zoom by hand',
} as const;

export const SOUND_CARD_LABELS = {
  muted: 'Muted',
  notInPart: (part: string) => `Not in ${part}`,
} as const;

export const SOUND_MASTER_LABELS = {
  title: 'Master',
  idle: 'IDLE',
  live: 'LIVE',
  hot: 'HOT',
  sidechain: (on: boolean) => `Sidechain ${on ? 'on' : 'off'}`,
} as const;

export const ALL_SOUND_LABELS = {
  SOUND_BAR_LABELS,
  SOUND_CARD_LABELS,
  SOUND_MASTER_LABELS,
} as const;
