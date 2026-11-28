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
  lanes: ['SOUNDS', 'FX (optional)', 'MASTER'],
  arrow: '→',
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
      body: 'TRACKS shows how the song is built: which sound plays in which part. SOUND is where you shape how each sound comes out. Switch here any time.',
    },
    tracks: {
      title: 'Switch sounds on per part',
      body: 'Each row is a sound, each column a part of the song. Click a cell to play that sound in that part. When a sound runs through FX, ▾ picks the clean or the FX version.',
    },
    parts: {
      title: 'Parts are your song',
      body: 'They play left to right, wider columns last longer. Click a part name to jump to it, set its length below, drag a column to move it, + STAGE adds a new one.',
    },
    drawer: {
      title: 'Pick your sounds',
      body: 'The drawer holds kicks, hats, bass lines, pads and FX. Drag one onto the SOUND screen, or press + Add to drop it straight into the part you are on.',
    },
    sound: {
      title: 'One card, one instrument',
      body: 'Turn the knobs, click the steps to change the rhythm, press DEEP for more. To shape it, drag the ● on its right edge onto an FX card, or drop an FX from the drawer onto the card.',
    },
    play: {
      title: 'Press play',
      body: 'PLAY or the Space bar starts the music. LOOP repeats the part you picked, SONG walks through every part like a full track.',
    },
    project: {
      title: 'Start fresh, tidy up, take it out',
      body: 'SET starts a new empty song, loads a starter set or replays this tour. On SOUND, drag a box on empty canvas to select many cards, then press Delete. EXPORT saves your set or sends it to Ableton Live 12.',
    },
  },
} as const;
