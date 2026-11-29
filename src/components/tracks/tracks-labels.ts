/** Words for the screens (TRACKS, SPLIT and SOUND) and the song grid. Plain musical language only. */

export const VIEW_LABELS = {
  group: 'Screen',
  tracks: 'TRACKS',
  tracksTitle: 'See the song: which sound plays in which part (V)',
  split: 'SPLIT',
  splitTitle: 'SOUND and TRACKS side by side (B)',
  sound: 'SOUND',
  soundTitle: 'Shape how each sound sounds, with knobs and FX cards (V)',
  splitRegion: 'SOUND and TRACKS side by side',
  divider: 'Resize SOUND and TRACKS',
  dividerTitle: 'Drag or use the arrow keys to resize. Double-click for half and half.',
} as const;

export const TRACKS_LABELS = {
  region: 'Song tracks',
  corner: 'SOUNDS',
  hint: 'Click a cell to play a sound in that part. ▾ picks an FX version. Click a name to shape it in SOUND.',
  empty: 'Add a kick from the list on the left. Then click a cell to play it in a part.',
  emptyArrow: '←',
  totalBars: (bars: number) => `${bars} BARS IN THE SONG`,
  openRow: (name: string) => `Open ${name} in SOUND`,
  fxTag: 'FX',
  fxRowTitle: 'An FX card that makes sound on its own',
  mute: 'M',
  muteTitle: (name: string) => `Mute ${name}`,
  solo: 'S',
  soloTitle: (name: string) => `Solo ${name}`,
  cellOn: (name: string, stage: string) => `${name} plays in ${stage}. Click to take it out.`,
  cellOff: (name: string, stage: string) => `Play ${name} in ${stage}`,
  versionOpen: '▾',
  versionMenu: (name: string, stage: string) => `How ${name} sounds in ${stage}`,
  clean: 'CLEAN',
  cleanTitle: 'The sound on its own, no FX',
  versionArrow: ' → ',
  shared: 'SHARED',
  sharedTitle: 'Other sounds flow through this FX too, so they join this part as well.',
  versionClose: 'DONE',
  launch: (stage: string) => `Launch ${stage}`,
  launchTitle: 'Click to play this part of the song. Double-click to rename it.',
  renameInput: (stage: string) => `New name for ${stage}`,
  renameTitle: 'Enter keeps the name, Esc cancels',
  duplicate: '+',
  duplicateTitle: (stage: string) => `Duplicate ${stage}: a copy right after it with the same sounds`,
  moveEarlier: '←',
  moveEarlierTitle: (stage: string) => `Move ${stage} earlier in the song`,
  moveLater: '→',
  moveLaterTitle: (stage: string) => `Move ${stage} later in the song`,
  remove: 'x',
  removeTitle: (stage: string) => `Remove ${stage}. UNDO brings it back.`,
  dragTitle: 'Drag a part to move it in the song',
  barsUnit: 'BARS',
  barsTitle: 'Length of this part, in bars',
  playhead: 'Now playing',
} as const;

export const LEVEL_LABELS = {
  title: (name: string) => `Volume of ${name}`,
  resetHint: 'Double-click for the normal level',
} as const;

export const PART_STRIP_LABELS = {
  region: 'Part of the song you hear',
  hearing: 'HEARING',
  partTitle: (stage: string) => `Hear ${stage}: cards that play there light up`,
  arrange: 'ARRANGE IN TRACKS',
  arrangeTitle: 'Pick which sound plays in which part on the TRACKS screen',
} as const;
