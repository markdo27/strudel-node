// SPDX-License-Identifier: AGPL-3.0-or-later

import { chordProgressionNotes, degreeToNote } from '../model/scales';
import type {
  Acid303SoundNode,
  DarkPadSoundNode,
  PatchMeta,
  SoundNode,
  StageKind,
  SubBassSoundNode,
} from '../model/schema';
import { soundLevelGain } from '../model/sound-level';
import { buildHiHatVoice, buildKickVoice, buildSnareVoice } from './drum-voices';
import { STEREO_FLOOR_HZ, acidSweepChain, mainPhraseRotation, padFilterDrift } from './motion';
import { clamp, clampInt, fmt, quoteSingle, wrapWithNodeMeta } from './voice-utils';

export interface VoiceCompileOptions {
  suppressInternalRumble?: boolean;
  /** The voice already runs through a Hall FX in this stage: skip the internal room so it is not reverbed twice. */
  suppressInternalRoom?: boolean;
  stageBars: number;
  /** Kind of the Stage being compiled. BUILD thins the kick, BREAK lifts its voices. */
  stageKind?: StageKind;
  /** Readable code for the CODE panel: no `_nodeId` tag. The sound itself is unchanged. */
  display?: boolean;
}

/** BUILD voices sit 9 dB down, except the build snare roll, which is the crescendo. */
const BUILD_STAGE_GAIN = 0.35;
/**
 * A breakdown is a dip: its voices sit about 4 dB down so the next drop lands harder. The starter
 * breaks carry three or four sounds (motif, space, light perc), so they stay present without a lift.
 */
const BREAK_STAGE_GAIN = 0.65;
/** Stabs spread their supersaw voices wider than a pad (superdough's default spread is 0.6). */
const STAB_SPREAD = 0.95;
/** Drones spread wider than superdough's default too: a wide bed above 150 Hz, the kick stays centre. */
const DRONE_SPREAD = 0.85;

function stageVoiceGain(node: SoundNode, stageKind: VoiceCompileOptions['stageKind']): number {
  if (stageKind === 'break') return BREAK_STAGE_GAIN;
  if (stageKind !== 'build') return 1;
  const isBuildRoll = node.soundType === 'snare' && node.params.autoBuildRoll === true;
  return isBuildRoll ? 1 : BUILD_STAGE_GAIN;
}

function buildAcid303Voice(node: Acid303SoundNode, meta: PatchMeta, options: VoiceCompileOptions): string {
  const { params } = node;
  if (!Array.isArray(params.steps) || params.steps.length === 0 || params.steps.every((s) => !s.active)) {
    return 'silence';
  }

  const wave = params.wave === 'square' ? 'square' : 'sawtooth';
  const tone = clamp(params.tone, 0, 1);
  const bite = clamp(params.bite, 0, 1);
  const drive = clamp(params.drive, 0, 1);
  const envDepth = clamp(params.envDepth, 0, 1);
  const decay = clamp(params.decay, 0, 1);
  const slideDensity = clamp(params.slideDensity, 0, 1);
  const octave = clampInt(params.octave, 1, 3);
  const baseEnv = 1.4 + envDepth * 4.6;

  const noteTokens: string[] = [];
  const envTokens: string[] = [];
  const gainTokens: string[] = [];
  const clipTokens: string[] = [];

  for (const step of params.steps) {
    if (!step.active) {
      noteTokens.push('~');
      envTokens.push('~');
      gainTokens.push('~');
      clipTokens.push('~');
    } else {
      noteTokens.push(degreeToNote(meta.rootNote, meta.scale, step.degree, octave));
      envTokens.push(fmt(step.accent ? baseEnv * 1.45 : baseEnv));
      gainTokens.push(step.accent ? '1' : '0.72');
      clipTokens.push(
        step.slide && slideDensity > 0.05
          ? fmt(1.1 + slideDensity * 0.45)
          : fmt(0.55 + decay * 0.35),
      );
    }
  }

  const lpfHz = 160 + Math.pow(tone, 1.8) * 2000;
  const lpq = 1 + bite * 12;
  const lpDecayVal = fmt(0.08 + decay * 0.26);
  const decayVal = fmt(0.12 + decay * 0.38);

  // The cutoff and resonance sweep over 16 bars, on top of the per-note envelope.
  let body =
    `note("${noteTokens.join(' ')}").s(${quoteSingle(wave)}).ftype('ladder')` +
    `${acidSweepChain(lpfHz, lpq)}.lpenv("${envTokens.join(' ')}").lpdecay(${lpDecayVal})` +
    `.decay(${decayVal}).clip("${clipTokens.join(' ')}").gain("${gainTokens.join(' ')}")`;

  if (slideDensity > 0.05) {
    body += `.slide(${fmt(slideDensity * 0.25)})`;
  }
  if (drive > 0.02) {
    body += `.distort(${fmt(0.35 + drive * 2.4)})`;
  }
  body += mainPhraseRotation('acid303', options.stageKind);

  return wrapWithNodeMeta(body, node, true, meta.swing, !options.display);
}

function buildSubBassVoice(
  node: SubBassSoundNode,
  meta: PatchMeta,
  options: VoiceCompileOptions,
): string {
  const { params } = node;
  if (!Array.isArray(params.steps) || params.steps.length === 0 || params.steps.every((s) => !s.active)) {
    return 'silence';
  }

  const weight = clamp(params.weight, 0, 1);
  const tone = clamp(params.tone, 0, 1);
  const subSawBlend = clamp(params.subSawBlend, 0, 1);
  const decay = clamp(params.decay, 0, 1);

  const grooveShape =
    params.groove === 'rolling16'
      ? { clip: 0.82, decay: fmt(0.12 + decay * 0.25) }
      : params.groove === 'hypnotic'
        ? { clip: 0.88, decay: fmt(0.16 + decay * 0.32) }
        : { clip: 0.72, decay: fmt(0.18 + decay * 0.35) };

  const noteMini = params.steps
    .map((s) => (s.active ? degreeToNote(meta.rootNote, meta.scale, s.degree, 1) : '~'))
    .join(' ');

  const baseGain = 0.52 + weight * 0.48;
  const lpfHz = fmt(110 + Math.pow(tone, 1.5) * 1600);

  let body: string;
  if (subSawBlend <= 0.02) {
    body = `note("${noteMini}").s('sine').lpf(${lpfHz}).decay(${grooveShape.decay}).clip(${grooveShape.clip}).gain(${fmt(baseGain)})`;
  } else if (subSawBlend >= 0.98) {
    body = `note("${noteMini}").s('sawtooth').lpf(${lpfHz}).decay(${grooveShape.decay}).clip(${grooveShape.clip}).gain(${fmt(baseGain * 0.85)})`;
  } else {
    const sineGain = fmt(baseGain * (1 - subSawBlend * 0.45));
    const sawGain = fmt(baseGain * subSawBlend * 0.65);
    body =
      `stack(\n` +
      `  note("${noteMini}").s('sine').decay(${grooveShape.decay}).clip(${grooveShape.clip}).gain(${sineGain}),\n` +
      `  note("${noteMini}").s('sawtooth').lpf(${lpfHz}).decay(${grooveShape.decay}).clip(${grooveShape.clip}).gain(${sawGain})\n` +
      `)`;
  }

  if (params.barTranspose) {
    const bars = Math.max(1, Math.round(options.stageBars));
    if (bars >= 4) {
      const w1 = Math.max(1, Math.round(bars / 2));
      const w2 = Math.max(1, Math.round(bars / 4));
      const w3 = Math.max(1, bars - w1 - w2);
      body += `.transpose("<0@${w1} 3@${w2} -2@${w3}>")`;
    } else {
      body += `.transpose("<0 0 3 -2>")`;
    }
  }
  body += mainPhraseRotation('subBass', options.stageKind);

  return wrapWithNodeMeta(body, node, true, meta.swing, !options.display);
}

function buildDarkPadVoice(
  node: DarkPadSoundNode,
  meta: PatchMeta,
  options: VoiceCompileOptions,
): string {
  const { params } = node;
  if (params.mode === 'warehouseStab' && params.stabHits <= 0) {
    return 'silence';
  }

  const chords = chordProgressionNotes(meta.rootNote, meta.scale, params.progressionId, 3);
  const chordMini = `<${chords.map((chord) => `[${chord.join(',')}]`).join(' ')}>`;

  const darkness = clamp(params.darkness, 0, 1);
  const motion = clamp(params.motion, 0, 1);
  const attack = clamp(params.attack, 0, 1);
  const release = clamp(params.release, 0, 1);
  const detune = clamp(params.detune, 0, 1);
  const hpTrim = clamp(params.hpTrim, 0, 1);
  const space = clamp(params.space, 0, 1);

  const lpfBase = 240 + Math.pow(1 - darkness, 1.6) * 3800;
  // Pads are stereo (supersaw voices spread across the field), so nothing under 150 Hz gets in.
  const hpfHz = fmt(Math.max(STEREO_FLOOR_HZ, 90 + hpTrim * 520));
  const detuneAmt = fmt(0.08 + detune * 0.45);
  const gainVal = fmt(0.45 + (1 - darkness) * 0.16);

  let structPart = '';
  let envPart: string;
  let spreadPart = '';

  if (params.mode === 'drone') {
    const att = fmt(0.08 + attack * 0.75);
    const rel = fmt(0.25 + release * 1.1);
    envPart = `.attack(${att}).release(${rel}).sustain(0.75).clip(0.95)`;
    spreadPart = `.spread(${fmt(DRONE_SPREAD)})`;
  } else if (params.mode === 'dubChord') {
    const hits = clampInt(params.stabHits, 1, 8);
    const dubStruct =
      hits === 1
        ? '~ 1 ~ ~'
        : hits === 2
          ? '~ ~ 1 ~ ~ ~ ~ ~ ~ 1 ~ ~ ~ ~ ~ ~'
          : `x(${hits},16,3)`;
    structPart = `.struct("${dubStruct}")`;
    const att = fmt(0.005 + attack * 0.06);
    const dec = fmt(0.12 + release * 0.32);
    const rel = fmt(0.12 + release * 0.4);
    envPart = `.attack(${att}).decay(${dec}).sustain(0).release(${rel})`;
    spreadPart = `.spread(${fmt(STAB_SPREAD)})`;
  } else {
    const hits = clampInt(params.stabHits, 1, 16);
    structPart = `.struct("x(${hits},16,2)")`;
    const att = fmt(0.004 + attack * 0.04);
    const dec = fmt(0.14 + release * 0.34);
    const rel = fmt(0.1 + release * 0.35);
    envPart = `.attack(${att}).decay(${dec}).sustain(0.12).release(${rel})`;
    spreadPart = `.spread(${fmt(STAB_SPREAD)})`;
  }

  const lpfPart = motion > 0.15 ? padFilterDrift(lpfBase, motion) : `.lpf(${fmt(lpfBase)})`;

  const roomPart = space > 0.02 && !options.suppressInternalRoom ? `.room(${fmt(space * 0.85)}).roomsize(${fmt(0.35 + space * 0.6)})` : '';
  const body = `note("${chordMini}")${structPart}.s('supersaw').detune(${detuneAmt})${spreadPart}${lpfPart}.hpf(${hpfHz})${envPart}.gain(${gainVal})${roomPart}`;
  return wrapWithNodeMeta(body, node, false, meta.swing, !options.display);
}

/**
 * One sound's Strudel code for a stage. The stage gain and the sound's own level (dB fader)
 * fold into one `.velocity()`, which superdough multiplies into `gain` before the voice leaves
 * its orbit. Live playback and the offline export run this same code, so the level applies to
 * both, ahead of the FX, ducking and the master.
 */
export function compileSoundVoice(
  node: SoundNode,
  meta: PatchMeta,
  options: VoiceCompileOptions,
): string {
  const voice = compileVoiceBody(node, meta, options);
  const velocity = stageVoiceGain(node, options.stageKind) * soundLevelGain(node.level);
  if (voice === 'silence' || Math.abs(velocity - 1) < 1e-4) return voice;
  return `${voice}.velocity(${fmt(velocity, 4)})`;
}

function compileVoiceBody(node: SoundNode, meta: PatchMeta, options: VoiceCompileOptions): string {
  switch (node.soundType) {
    case 'kick':
      return buildKickVoice(node, meta, options);
    case 'hihat':
      return buildHiHatVoice(node, meta, options);
    case 'snare':
      return buildSnareVoice(node, meta, options);
    case 'acid303':
      return buildAcid303Voice(node, meta, options);
    case 'subBass':
      return buildSubBassVoice(node, meta, options);
    case 'darkPad':
      return buildDarkPadVoice(node, meta, options);
  }
}
