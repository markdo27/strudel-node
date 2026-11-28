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
  newCanvas: 'NEW',
  newCanvasTitle: 'Start a new project on a blank canvas. UNDO brings your last set back.',
  guide: '? GUIDE',
  guideTitle: 'Show the quick tour again',
} as const;

export const WIRING_LABELS = {
  legendRegion: 'How sound flows through the canvas',
  lanes: ['SOUNDS', 'FX (optional)', 'STAGES', 'MASTER'],
  arrow: '→',
  legendHint: 'Drag the ● on the right edge of a card onto a Stage.',
  selectHint: 'Drag on empty canvas to select many cards. Scroll or right-drag to move around, Ctrl + scroll to zoom.',
  dragFromSound: 'Drop on a STAGE to play this sound in that part of the song, or on an FX card to shape it first.',
  dragFromFx: 'Drop on a STAGE to hear this FX chain there, or on another FX card to chain them.',
  dragToInput: 'Drop on a sound or FX card to plug it in here.',
  notPlaying: 'NOT PLAYING',
  notPlayingTitle: 'This card reaches no stage yet. Drag its ● onto a Stage to hear it.',
  soundOutTitle: 'Drag from here onto a Stage (or an FX card) to wire this sound in',
  fxInTitle: 'Plug a sound or another FX card in here',
  fxOutTitle: 'Drag from here onto a Stage, or into another FX card',
  stageInTitle: 'Plug sounds and FX in here to play them in this part of the song',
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
  skipTitle: 'Close the tour. ? GUIDE in the top bar opens it again.',
  steps: {
    drawer: {
      title: 'Pick your sounds',
      body: 'The drawer holds kicks, hats, bass lines, pads and FX. Drag one onto the canvas, or press + Add to drop it straight into the stage you are on.',
    },
    sound: {
      title: 'One card, one instrument',
      body: 'Turn the knobs, click the steps to change the rhythm, or press DEEP for more controls.',
    },
    port: {
      title: 'Wire it into a stage',
      body: 'A sound only plays in the stages it is wired to. Drag the ● on its right edge onto a Stage card. Want it shaped? Drop it on an FX card first, then wire the FX to the Stage.',
    },
    stage: {
      title: 'Stages are your song',
      body: 'INTRO, BUILD, MAIN, BREAK and OUTRO play in that order. Click a stage to jump to it. Cards that feed the picked stage light up.',
    },
    play: {
      title: 'Press play',
      body: 'PLAY or the Space bar starts the music. LOOP STAGE repeats the stage you picked, FLOW SONG walks through every stage like a full track.',
    },
    project: {
      title: 'Start fresh, tidy up, take it out',
      body: 'NEW opens a blank canvas. Drag a box on empty canvas to select many cards, then press Delete. EXPORT saves your set or sends it to Ableton Live 12.',
    },
  },
} as const;
