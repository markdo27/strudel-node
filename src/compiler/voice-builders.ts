import { chordProgressionNotes, degreeToNote } from '../model/scales';
import type {
  Acid303SoundNode,
  DarkPadSoundNode,
  HiHatSoundNode,
  KickSoundNode,
  PatchMeta,
  SnareParams,
  SnareSoundNode,
  SoundNode,
  StageKind,
  SubBassSoundNode,
} from '../model/schema';
import { TECHNO_SAMPLE_MAP } from '../presets/sample-manifest';

export interface VoiceCompileOptions {
  suppressInternalRumble?: boolean;
  /** The voice already runs through a Hall FX in this stage: skip the internal room so it is not reverbed twice. */
  suppressInternalRoom?: boolean;
  stageBars: number;
  /** Kind of the Stage being compiled. BUILD thins the kick, BREAK lifts its voices. */
  stageKind?: StageKind;
}

/**
 * Gain staging. The kick sample layer used to peak at +4.5..+6.6 dBFS before the master, which
 * left the hats and claps 20+ dB under it. Kick headroom comes down, the tops come up about 6 dB.
 */
const KICK_SAMPLE_BASE_GAIN = 0.42;
const KICK_SAMPLE_PUNCH_GAIN = 0.25;
const KICK_SUB_GAIN = 0.62;
/** Largest superdough `distort` amount the kick sample layer may get (drive 1). */
const KICK_MAX_DISTORT = 1.2;
const KICK_MIN_DISTORT = 0.3;
/** About +6 dB on hats and claps/snares compared with the first release. */
const HAT_LEVEL = 2;
const SNARE_LEVEL = 2;
/**
 * Stage energy. In BUILD the kick loses its sub and low end (a high-passed kick), so the drop
 * into MAIN lands with more weight; through the master limiter BUILD used to be as loud as MAIN.
 */
const BUILD_KICK_HPF_HZ = 200;
const BUILD_KICK_GAIN = 0.75;
/** BUILD voices sit 6 dB down, except the build snare roll, which is the crescendo. */
const BUILD_STAGE_GAIN = 0.5;
/** A breakdown has no kick, so its voices sat 13+ LU under MAIN after the master. About +5 dB. */
const BREAK_STAGE_GAIN = 1.8;

function stageVoiceGain(node: SoundNode, stageKind: VoiceCompileOptions['stageKind']): number {
  if (stageKind === 'break') return BREAK_STAGE_GAIN;
  if (stageKind !== 'build') return 1;
  const isBuildRoll = node.soundType === 'snare' && node.params.autoBuildRoll === true;
  return isBuildRoll ? 1 : BUILD_STAGE_GAIN;
}

const SNARE_BANK_MAP: Record<SnareParams['soundKind'], keyof typeof TECHNO_SAMPLE_MAP> = {
  clap909: 't909_cp',
  indSnare: 'tind_sd',
  rim: 't909_rm',
  metal: 't909_cr',
};

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function clampInt(value: number, min: number, max: number): number {
  return Math.round(clamp(value, min, max));
}

function fmt(value: number, decimals = 3): string {
  const safe = Number.isFinite(value) ? value : 0;
  const rounded = Number(safe.toFixed(decimals));
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

function quoteSingle(value: string): string {
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

function wrapWithNodeMeta(
  expr: string,
  node: SoundNode,
  applySwing: boolean,
  swing: number,
): string {
  const swingAmt = clamp(swing, 0, 1);
  const swingChain = applySwing && swingAmt > 0.005 ? `.swingBy(${fmt(swingAmt)}, 8)` : '';
  const orbitId = Math.max(0, Math.round(Number.isFinite(node.orbitId) ? node.orbitId : 0));
  return `${expr}${swingChain}.set({ _nodeId: ${quoteSingle(node.id)} }).orbit(${orbitId})`;
}

function buildKickVoice(
  node: KickSoundNode,
  meta: PatchMeta,
  options: VoiceCompileOptions,
): string {
  const { params } = node;
  if (!Array.isArray(params.steps) || params.steps.length === 0 || params.steps.every((v) => !(v > 0))) {
    return 'silence';
  }

  const bank: keyof typeof TECHNO_SAMPLE_MAP =
    params.sampleBank === 'tind_bd' ? 'tind_bd' : 't909_bd';
  const maxIndex = Math.max(0, (TECHNO_SAMPLE_MAP[bank]?.length ?? 1) - 1);
  const sampleIndex = clampInt(params.sampleIndex, 0, maxIndex);
  const punch = clamp(params.punch, 0, 1);
  const drive = clamp(params.drive, 0, 1);
  const subBlend = clamp(params.subBlend, 0, 1);
  const subDecay = clamp(params.subDecay, 0, 1);
  const pitchPunch = clamp(params.pitchPunch, 0, 1);
  const rumble = clamp(params.rumble, 0, 1);
  const rumbleTone = clamp(params.rumbleTone, 0, 1);

  const inBuild = options.stageKind === 'build';
  const structMini = params.steps.map((v) => (v > 0 ? '1' : '~')).join(' ');
  const sampleGainMini = params.steps
    .map((v) => {
      if (!(v > 0)) return '~';
      const vel = v > 1 ? Math.min(1.1, 0.75 + (v - 1) * 0.25) : clamp(v, 0, 1);
      return fmt(vel * (KICK_SAMPLE_BASE_GAIN + punch * KICK_SAMPLE_PUNCH_GAIN) * (inBuild ? BUILD_KICK_GAIN : 1));
    })
    .join(' ');

  let sampleLayer = `s(${quoteSingle(bank)}).struct("${structMini}").n(${sampleIndex}).gain("${sampleGainMini}")`;
  if (drive > 0.02) {
    sampleLayer += `.distort(${fmt(KICK_MIN_DISTORT + drive * (KICK_MAX_DISTORT - KICK_MIN_DISTORT))})`;
  }
  if (inBuild) sampleLayer += `.hpf(${BUILD_KICK_HPF_HZ})`;

  const layers: string[] = [sampleLayer];

  if (subBlend > 0.01 && !inBuild) {
    const subNote = degreeToNote(meta.rootNote, meta.scale, 0, 1);
    const subGainMini = params.steps
      .map((v) => {
        if (!(v > 0)) return '~';
        const vel = v > 1 ? 1 : clamp(v, 0, 1);
        return fmt(vel * subBlend * KICK_SUB_GAIN);
      })
      .join(' ');

    // The sub layer stays clean: distorting a sine sub only adds peak, not weight.
    const subLayer =
      `note(${quoteSingle(subNote)}).s('sbd').struct("${structMini}")` +
      `.decay(${fmt(0.16 + subDecay * 0.6)})` +
      `.penv(${fmt(16 + pitchPunch * 44)})` +
      `.pdecay(${fmt(0.025 + pitchPunch * 0.14)})` +
      `.gain("${subGainMini}")`;
    layers.push(subLayer);
  }

  if (rumble > 0.02 && !options.suppressInternalRumble && !inBuild) {
    const rumblePattern = [0, 0.35, 0.85, 0.55, 0, 0.35, 0.85, 0.55, 0, 0.35, 0.85, 0.55, 0, 0.35, 0.85, 0.55];
    const rumbleStruct = rumblePattern.map((w) => (w > 0 ? '1' : '~')).join(' ');
    const rumbleGainMini = rumblePattern
      .map((w) => (w > 0 ? fmt(w * (0.22 + rumble * 0.42)) : '~'))
      .join(' ');
    const rumbleLpf = fmt(70 + rumbleTone * 150);
    const rumbleDecay = fmt(0.16 + rumble * 0.24);

    const rumbleLayer =
      `s(${quoteSingle(bank)}).struct("${rumbleStruct}").n(${sampleIndex})` +
      `.lpf(${rumbleLpf}).lpq(2).decay(${rumbleDecay}).gain("${rumbleGainMini}")`;
    layers.push(rumbleLayer);
  }

  const body = layers.length === 1 ? layers[0] : `stack(\n  ${layers.join(',\n  ')}\n)`;
  return wrapWithNodeMeta(body, node, false, meta.swing);
}

function buildHiHatVoice(node: HiHatSoundNode, meta: PatchMeta): string {
  const { params } = node;
  const closedIndex = clampInt(params.closedIndex, 0, TECHNO_SAMPLE_MAP.t909_ch.length - 1);
  const openIndex = clampInt(params.openIndex, 0, TECHNO_SAMPLE_MAP.t909_oh.length - 1);
  const openness = clamp(params.openness, 0, 1);
  const movement = clamp(params.movement, 0, 1);
  const brightness = clamp(params.brightness, 0, 1);
  const closedOpenBlend = clamp(params.closedOpenBlend, 0, 1);
  const stereoDrift = clamp(params.stereoDrift, 0, 1);
  const hpTrim = clamp(params.hpTrim, 0, 1);

  let body: string;

  if (params.euclideanEnabled) {
    const rawSteps = Math.round(params.euclideanSteps);
    const rawHits = Math.round(params.euclideanHits);
    if (!Number.isFinite(rawSteps) || rawSteps <= 0 || !Number.isFinite(rawHits) || rawHits <= 0) {
      return 'silence';
    }
    const eSteps = Math.max(1, rawSteps);
    const hits = clampInt(rawHits, 1, eSteps);
    const rot = ((Math.round(Number.isFinite(params.euclideanRotate) ? params.euclideanRotate : 0) % eSteps) + eSteps) % eSteps;

    const closedLayer = `s('t909_ch').struct("x(${hits},${eSteps},${rot})").n(${closedIndex}).gain(${fmt((0.55 + movement * 0.25) * HAT_LEVEL)})`;
    if (openness >= 0.35 || closedOpenBlend >= 0.45) {
      const openHits = Math.max(1, Math.floor(hits / 3));
      const openRot = (rot + 2) % eSteps;
      const openLayer = `s('t909_oh').struct("x(${openHits},${eSteps},${openRot})").n(${openIndex}).gain(${fmt((0.35 + openness * 0.42) * HAT_LEVEL)})`;
      body = `stack(\n  ${closedLayer},\n  ${openLayer}\n)`;
    } else {
      body = closedLayer;
    }
  } else {
    if (!Array.isArray(params.steps) || params.steps.length === 0 || params.steps.every((v) => !(v > 0))) {
      return 'silence';
    }
    const openMetric = openness * 0.6 + closedOpenBlend * 0.4;
    const useOpenForAccent = openMetric >= 0.35;

    const sTokens: string[] = [];
    const nTokens: string[] = [];
    const gTokens: string[] = [];

    for (const v of params.steps) {
      if (!(v > 0)) {
        sTokens.push('~');
        nTokens.push('~');
        gTokens.push('~');
      } else if (v >= 2) {
        sTokens.push(useOpenForAccent ? 't909_oh' : 't909_ch');
        nTokens.push(String(useOpenForAccent ? openIndex : closedIndex));
        gTokens.push(fmt((0.74 + brightness * 0.22) * HAT_LEVEL));
      } else {
        sTokens.push('t909_ch');
        nTokens.push(String(closedIndex));
        gTokens.push(fmt((0.38 + movement * 0.24) * HAT_LEVEL));
      }
    }

    body = `s("${sTokens.join(' ')}").n("${nTokens.join(' ')}").gain("${gTokens.join(' ')}")`;
  }

  const hpfHz = fmt(180 + hpTrim * 1800);
  const lpfHz = fmt(4000 + brightness * 11000);
  const decaySec = fmt(0.06 + openness * 0.24);
  body += `.hpf(${hpfHz}).lpf(${lpfHz}).decay(${decaySec})`;

  if (stereoDrift > 0.02) {
    const spread = clamp(stereoDrift * 0.35, 0.02, 0.4);
    body += `.pan(sine.range(${fmt(0.5 - spread)}, ${fmt(0.5 + spread)}).slow(3))`;
  }

  return wrapWithNodeMeta(body, node, true, meta.swing);
}

function buildSnareVoice(
  node: SnareSoundNode,
  meta: PatchMeta,
  options: VoiceCompileOptions,
): string {
  const { params } = node;
  if (!Array.isArray(params.steps) || params.steps.length === 0 || params.steps.every((v) => !(v > 0))) {
    return 'silence';
  }

  const bank = SNARE_BANK_MAP[params.soundKind] ?? 't909_cp';
  const maxIndex = Math.max(0, (TECHNO_SAMPLE_MAP[bank]?.length ?? 1) - 1);
  const sampleIndex = clampInt(params.sampleIndex, 0, maxIndex);
  const snap = clamp(params.snap, 0, 1);
  const space = clamp(params.space, 0, 1);
  const fill = clamp(params.fill, 0, 1);
  const bpTone = clamp(params.bpTone, 0, 1);
  const pitch = clamp(params.pitch, 0, 1);

  const structMini = params.steps.map((v) => (v > 0 ? '1' : '~')).join(' ');
  const gainMini = params.steps
    .map((v) => {
      if (!(v > 0)) return '~';
      const base = v >= 2 ? 0.92 : 0.45 + fill * 0.25;
      return fmt(base * (0.68 + snap * 0.32) * SNARE_LEVEL);
    })
    .join(' ');

  const baseLayer = `s(${quoteSingle(bank)}).struct("${structMini}").gain("${gainMini}")`;

  let body: string;
  if (params.autoBuildRoll && options.stageBars >= 4) {
    const baseBars = Math.max(1, Math.round(options.stageBars) - 2);
    const roll2Gains = Array.from({ length: 8 }, (_, i) => fmt((0.45 + (i / 7) * 0.45) * SNARE_LEVEL)).join(' ');
    const roll4Gains = Array.from({ length: 16 }, (_, i) => fmt((0.45 + (i / 15) * 0.52) * SNARE_LEVEL)).join(' ');
    const roll2Layer = `s(${quoteSingle(bank)}).struct("1*8").gain("${roll2Gains}")`;
    const roll4Layer = `s(${quoteSingle(bank)}).struct("1*16").gain("${roll4Gains}")`;
    body = `arrange(\n  [${baseBars}, ${baseLayer}],\n  [1, ${roll2Layer}],\n  [1, ${roll4Layer}]\n)`;
  } else {
    body = baseLayer;
  }

  body +=
    `.n(${sampleIndex})` +
    `.bpf(${fmt(480 + bpTone * 2800)}).bpq(${fmt(0.7 + snap * 1.8)})` +
    `.speed(${fmt(0.65 + pitch * 0.7)})` +
    `.decay(${fmt(0.12 + (1 - snap) * 0.28)})`;

  if (space > 0.02) {
    body += `.room(${fmt(space * 0.5)})`;
  }

  return wrapWithNodeMeta(body, node, true, meta.swing);
}

function buildAcid303Voice(node: Acid303SoundNode, meta: PatchMeta): string {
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

  const lpfHz = fmt(160 + Math.pow(tone, 1.8) * 2000);
  const lpqVal = fmt(1 + bite * 12);
  const lpDecayVal = fmt(0.08 + decay * 0.26);
  const decayVal = fmt(0.12 + decay * 0.38);

  let body =
    `note("${noteTokens.join(' ')}").s(${quoteSingle(wave)}).ftype('ladder')` +
    `.lpf(${lpfHz}).lpq(${lpqVal}).lpenv("${envTokens.join(' ')}").lpdecay(${lpDecayVal})` +
    `.decay(${decayVal}).clip("${clipTokens.join(' ')}").gain("${gainTokens.join(' ')}")`;

  if (slideDensity > 0.05) {
    body += `.slide(${fmt(slideDensity * 0.25)})`;
  }
  if (drive > 0.02) {
    body += `.distort(${fmt(0.35 + drive * 2.4)})`;
  }

  return wrapWithNodeMeta(body, node, true, meta.swing);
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

  return wrapWithNodeMeta(body, node, true, meta.swing);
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
  const hpfHz = fmt(90 + hpTrim * 520);
  const detuneAmt = fmt(0.08 + detune * 0.45);
  const gainVal = fmt(0.45 + (1 - darkness) * 0.16);

  let structPart = '';
  let envPart: string;

  if (params.mode === 'drone') {
    const att = fmt(0.08 + attack * 0.75);
    const rel = fmt(0.25 + release * 1.1);
    envPart = `.attack(${att}).release(${rel}).sustain(0.75).clip(0.95)`;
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
  } else {
    const hits = clampInt(params.stabHits, 1, 16);
    structPart = `.struct("x(${hits},16,2)")`;
    const att = fmt(0.004 + attack * 0.04);
    const dec = fmt(0.14 + release * 0.34);
    const rel = fmt(0.1 + release * 0.35);
    envPart = `.attack(${att}).decay(${dec}).sustain(0.12).release(${rel})`;
  }

  let lpfPart: string;
  if (motion > 0.15) {
    const lo = fmt(Math.max(120, lpfBase * (1 - motion * 0.35)));
    const hi = fmt(Math.min(12000, lpfBase * (1 + motion * 0.45)));
    lpfPart = `.lpf(sine.range(${lo}, ${hi}).slow(4))`;
  } else {
    lpfPart = `.lpf(${fmt(lpfBase)})`;
  }

  const roomPart = space > 0.02 && !options.suppressInternalRoom ? `.room(${fmt(space * 0.85)}).roomsize(${fmt(0.35 + space * 0.6)})` : '';
  const body = `note("${chordMini}")${structPart}.s('supersaw').detune(${detuneAmt})${lpfPart}.hpf(${hpfHz})${envPart}.gain(${gainVal})${roomPart}`;
  return wrapWithNodeMeta(body, node, false, meta.swing);
}

export function compileSoundVoice(
  node: SoundNode,
  meta: PatchMeta,
  options: VoiceCompileOptions,
): string {
  const voice = compileVoiceBody(node, meta, options);
  const stageGain = stageVoiceGain(node, options.stageKind);
  if (voice === 'silence' || stageGain === 1) return voice;
  return `${voice}.velocity(${fmt(stageGain)})`;
}

function compileVoiceBody(node: SoundNode, meta: PatchMeta, options: VoiceCompileOptions): string {
  switch (node.soundType) {
    case 'kick':
      return buildKickVoice(node, meta, options);
    case 'hihat':
      return buildHiHatVoice(node, meta);
    case 'snare':
      return buildSnareVoice(node, meta, options);
    case 'acid303':
      return buildAcid303Voice(node, meta);
    case 'subBass':
      return buildSubBassVoice(node, meta, options);
    case 'darkPad':
      return buildDarkPadVoice(node, meta, options);
  }
}
