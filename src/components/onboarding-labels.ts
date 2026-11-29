/** Words for box selection, a new project, wiring help and the first-run tour. */

export const SELECTION_LABELS = {
  region: 'Selected cards',
  count: (count: number) => `${count} cards selected`,
  remove: 'DELETE',
  removeTitle: 'Remove every selected card (Delete key). UNDO brings them back.',
  clear: 'CLEAR',
  clearTitle: 'Unselect everything (Esc)',
} as const;

export const PROJECT_LABELS = {
  setMenu: 'SET',
  setMenuTitle: 'New song, starter sets and the guide',
  menu: 'Set menu',
  newSong: 'New empty song',
  newSongTitle: 'One empty 8-bar part with the same tempo and key. UNDO brings your last set back.',
  starters: 'Load a starter set',
  showGuide: 'Show the guide and tour',
  showGuideTitle: 'Bring back the tips and play the quick tour again',
} as const;

export const WIRING_LABELS = {
  legendRegion: 'How sound flows on this screen',
  help: '?',
  helpTitle: 'How this screen works',
  flowHint: 'Every sound ends at MASTER OUT. The faint cables show where it goes. Drop an FX on one to shape that sound.',
  legendHint: 'Shape how each sound comes out here. Which part of the song it plays in is set on TRACKS.',
  selectHint: 'Drag on empty canvas to select many cards. Scroll or right-drag to move around, Ctrl + scroll to zoom.',
  dragFromSound: 'Drop on an FX card to shape this sound. The FX then plays wherever the sound played.',
  dragFromFx: 'Drop on another FX card to chain them.',
  dragToInput: 'Drop on a sound or FX card to plug it in here.',
  notPlaying: 'NOT IN THE SONG YET',
  notPlayingTitle: 'This card plays in no part yet. Click to open TRACKS and switch it on in a part.',
  soundOutTitle: 'Drag from here onto an FX card to shape this sound',
  fxInTitle: 'Plug a sound or another FX card in here',
  fxOutTitle: 'Drag from here into another FX card to chain them',
} as const;

export interface TourStepText {
  title: string;
  body: string;
}

export const TOUR_LABELS = {
  region: 'Quick tour',
  step: (index: number, total: number) => `STEP ${index} / ${total}`,
  next: 'NEXT',
  back: 'BACK',
  done: 'START JAMMING',
  skip: 'SKIP',
  skipTitle: 'Close the tour. The SET menu in the top bar opens it again.',
  steps: {
    tabs: {
      title: 'Two screens, one song',
      body: 'TRACKS shows which sound plays in which part of the song. SOUND is where you shape how each sound comes out. Switch here, or press V.',
    },
    tracks: {
      title: 'Click a cell',
      body: 'Each row is a sound, each column a part of the song. Click a cell to switch that sound on in that part. Click it again to switch it off.',
    },
    presets: {
      title: 'Add sounds',
      body: 'PRESETS holds every sound. Click ▶ to hear one bar of it first, and ■ to stop. + adds it to the part. Press / to search.',
    },
    play: {
      title: 'Press play',
      body: 'PLAY or the Space bar starts the music. Keys 1 to 9 jump between parts. Press ? any time to see every shortcut.',
    },
  },
} as const;
