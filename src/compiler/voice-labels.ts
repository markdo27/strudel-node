// SPDX-License-Identifier: AGPL-3.0-or-later

import type { DarkPadSoundNode, SoundNode, SoundNodeType } from '../model/schema';

/** The plain word for what each sound plays, for the comment above its code. */
const SOUND_WORDS: Readonly<Record<SoundNodeType, string>> = {
  kick: 'kick',
  hihat: 'hi-hat',
  snare: 'snare',
  acid303: 'acid 303',
  subBass: 'sub bass',
  darkPad: 'pad',
};

const PAD_MODE_WORDS: Readonly<Record<DarkPadSoundNode['params']['mode'], string>> = {
  drone: 'drone pad',
  dubChord: 'dub chord',
  warehouseStab: 'chord stab',
};

/** Line breaks would end the comment early and leak the rest of the name into the code. */
function oneLine(text: string): string {
  return text.replace(/[\r\n\p{Zl}\p{Zp}]+/gu, ' ').trim();
}

export function soundWord(node: SoundNode): string {
  if (node.soundType === 'darkPad') return PAD_MODE_WORDS[node.params.mode] ?? SOUND_WORDS.darkPad;
  return SOUND_WORDS[node.soundType];
}

/** `// Warehouse Kick (kick)`: the sound's name and what it plays. */
export function voiceComment(node: SoundNode): string {
  const name = oneLine(node.label);
  const word = soundWord(node);
  if (!name) return `// ${word}`;
  return name.toLowerCase() === word ? `// ${name}` : `// ${name} (${word})`;
}

/** A part's header in the full song: `// ---- 2. MAIN: 16 bars (bars 17 to 32) ----`. */
export function partHeader(index: number, label: string, bars: number, startBar: number): string {
  const name = oneLine(label) || 'PART';
  const endBar = startBar + bars - 1;
  return `// ---- ${index}. ${name}: ${bars} bars (bars ${startBar} to ${endBar}) ----`;
}
