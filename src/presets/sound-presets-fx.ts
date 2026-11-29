import { fxPreset, type NodePresetDef } from './preset-builders';

/** Extra FX: each one a move a part needs (muffle a motif, thin the hats, close the outro). */
export const EXTRA_FX_PRESETS: readonly NodePresetDef[] = [
  // Filters (3)
  fxPreset<'filter'>(
    'fx-break-muffle',
    'filter',
    'warehouse',
    'Breakdown Muffle',
    'Closes a sound down to a dark, distant version of itself, for intros and breakdowns.',
    {
      mode: 'lowpass',
      tone: 0.34,
      resonance: 0.3,
      autoMove: 0.22,
    },
  ),
  fxPreset<'filter'>(
    'fx-thin-air',
    'filter',
    'minimal',
    'Thin Air Filter',
    'Takes the body out of hats and percussion so only the top end sweeps and shimmers.',
    {
      mode: 'highpass',
      tone: 0.62,
      resonance: 0.3,
      autoMove: 0.28,
    },
  ),
  fxPreset<'filter'>(
    'fx-acid-wah',
    'filter',
    'acid',
    'Acid Wah Sweep',
    'A sharp, moving band that makes a held line talk and wobble.',
    {
      mode: 'bandpass',
      tone: 0.5,
      resonance: 0.7,
      autoMove: 0.66,
    },
  ),

  // Risers (2)
  fxPreset<'filterRiser'>(
    'fx-tension-sweep',
    'filterRiser',
    'industrial',
    'Tension Sweep Up',
    'A tight climb with heavy noise on top, short and hard into the drop.',
    {
      shape: 'tensionRise',
      startHz: 320,
      endHz: 8000,
      noiseLift: 0.52,
    },
  ),
  fxPreset<'filterRiser'>(
    'fx-closing-sweep',
    'filterRiser',
    'minimal',
    'Closing Down Sweep',
    'Starts open and slowly closes, the way a set fades a track out.',
    {
      shape: 'closeDown',
      startHz: 12000,
      endHz: 420,
      noiseLift: 0.08,
    },
  ),

  // Echoes (2)
  fxPreset<'tapeDelay'>(
    'fx-dub-quarter-echo',
    'tapeDelay',
    'minimal',
    'Dub Quarter Echo',
    'Long, dark quarter-note repeats that keep a single chord hit going for bars.',
    {
      sync: '1/4',
      echoes: 0.72,
      mix: 0.4,
      darkness: 0.7,
    },
  ),
  fxPreset<'tapeDelay'>(
    'fx-dotted-bounce',
    'tapeDelay',
    'acid',
    'Dotted 8th Bounce',
    'Bright dotted-eighth repeats that turn a simple line into a rolling one.',
    {
      sync: '3/8',
      echoes: 0.48,
      mix: 0.3,
      darkness: 0.38,
    },
  ),

  // Rooms and rumble (3)
  fxPreset<'hallSpace'>(
    'fx-concrete-room',
    'hallSpace',
    'industrial',
    'Concrete Small Room',
    'A short, hard room that glues percussion together without washing it out.',
    {
      size: 0.34,
      mix: 0.3,
      lowCutHz: 300,
    },
  ),
  fxPreset<'hallSpace'>(
    'fx-bunker-cathedral',
    'hallSpace',
    'warehouse',
    'Bunker Cathedral',
    'Huge, slow space for pads and lone chord hits in a breakdown.',
    {
      size: 0.95,
      mix: 0.52,
      lowCutHz: 240,
    },
  ),
  fxPreset<'rumble'>(
    'fx-soft-rumble',
    'rumble',
    'minimal',
    'Soft Floor Rumble',
    'A gentle low tail behind the kick, warmth without the boom.',
    {
      subLevel: 0.44,
      roomSize: 0.4,
      tone: 0.24,
      dryPass: true,
    },
  ),

  // Drive (2)
  fxPreset<'driveChop'>(
    'fx-eighth-grind',
    'driveChop',
    'industrial',
    'Eighth Gate Grind',
    'Gritty drive cut into straight eighths, for a pounding machine feel.',
    {
      grit: 0.44,
      chop: '8th',
      mix: 0.5,
    },
  ),
  fxPreset<'driveChop'>(
    'fx-warm-drive',
    'driveChop',
    'warehouse',
    'Warm Tape Drive',
    'Light saturation with no chopping, adds weight and edge to bass and pads.',
    {
      grit: 0.3,
      chop: 'off',
      mix: 0.4,
    },
  ),
];
