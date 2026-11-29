// SPDX-License-Identifier: AGPL-3.0-or-later

import { degreeToNote } from '../model/scales';
import type { HiHatSoundNode, KickSoundNode, PatchMeta, SnareParams, SnareSoundNode } from '../model/schema';
import { TECHNO_SAMPLE_MAP } from '../presets/sample-manifest';
import {
  buildBarRows,
  fillPeriodBars,
  fillStep,
  grooveRowCount,
  humanizeFactor,
  isFillBar,
  isHatGhostSlot,
  isSnareGhostSlot,
} from './groove';
import { hatDecayDrift, hatPanWidth, panRowMini, snarePanWidth, snareSpeedChain } from './motion';
import type { VoiceCompileOptions } from './voice-builders';
import { clamp, clampInt, fmt, isEmptyGrid, quoteSingle, wrapWithNodeMeta } from './voice-utils';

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

/** Ghost notes sit about 10 dB under a normal hit. Hats ghost once the movement knob is past half. */
const HAT_GHOST_GAIN = 0.16;
const HAT_GHOST_MIN_MOVEMENT = 0.5;
/** Snares fill once `fill` reaches 0.2 and add ghost notes from 0.3. */
const SNARE_FILL_MIN = 0.2;
const SNARE_GHOST_MIN = 0.3;
const SNARE_GHOST_GAIN = 0.2;
const SNARE_GRACE_GAIN = 0.32;

const SNARE_BANK_MAP: Record<SnareParams['soundKind'], keyof typeof TECHNO_SAMPLE_MAP> = {
  clap909: 't909_cp',
  indSnare: 'tind_sd',
  rim: 't909_rm',
  metal: 't909_cr',
};

/** The kick drops out on the last beat of each phrase, so the next downbeat lands harder. */
function kickPlaysAt(steps: readonly number[], bar: number, step: number, period: number): boolean {
  if (!(steps[step] > 0)) return false;
  return !(isFillBar(bar, period) && step >= Math.floor(steps.length * 0.75));
}

export function buildKickVoice(node: KickSoundNode, meta: PatchMeta, options: VoiceCompileOptions): string {
  const { params } = node;
  if (isEmptyGrid(params.steps)) return 'silence';

  const bank: keyof typeof TECHNO_SAMPLE_MAP = params.sampleBank === 'tind_bd' ? 'tind_bd' : 't909_bd';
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
  const steps = params.steps;
  const period = fillPeriodBars(options.stageBars);
  const rowCount = grooveRowCount(options.stageBars);
  const structMini = buildBarRows(rowCount, steps.length, (bar, i) => (kickPlaysAt(steps, bar, i, period) ? '1' : '~'));
  const sampleGainMini = buildBarRows(rowCount, steps.length, (bar, i) => {
    if (!kickPlaysAt(steps, bar, i, period)) return '~';
    const v = steps[i];
    const vel = v > 1 ? Math.min(1.1, 0.75 + (v - 1) * 0.25) : clamp(v, 0, 1);
    return fmt(vel * (KICK_SAMPLE_BASE_GAIN + punch * KICK_SAMPLE_PUNCH_GAIN) * (inBuild ? BUILD_KICK_GAIN : 1));
  });

  let sampleLayer = `s(${quoteSingle(bank)}).struct("${structMini}").n(${sampleIndex}).gain("${sampleGainMini}")`;
  if (drive > 0.02) {
    sampleLayer += `.distort(${fmt(KICK_MIN_DISTORT + drive * (KICK_MAX_DISTORT - KICK_MIN_DISTORT))})`;
  }
  if (inBuild) sampleLayer += `.hpf(${BUILD_KICK_HPF_HZ})`;

  const layers: string[] = [sampleLayer];

  if (subBlend > 0.01 && !inBuild) {
    const subNote = degreeToNote(meta.rootNote, meta.scale, 0, 1);
    const subGainMini = buildBarRows(rowCount, steps.length, (bar, i) => {
      if (!kickPlaysAt(steps, bar, i, period)) return '~';
      const v = steps[i];
      return fmt((v > 1 ? 1 : clamp(v, 0, 1)) * subBlend * KICK_SUB_GAIN);
    });
    // The sub layer stays clean: distorting a sine sub only adds peak, not weight.
    layers.push(
      `note(${quoteSingle(subNote)}).s('sbd').struct("${structMini}")` +
        `.decay(${fmt(0.16 + subDecay * 0.6)})` +
        `.penv(${fmt(16 + pitchPunch * 44)})` +
        `.pdecay(${fmt(0.025 + pitchPunch * 0.14)})` +
        `.gain("${subGainMini}")`,
    );
  }

  if (rumble > 0.02 && !options.suppressInternalRumble && !inBuild) {
    const rumblePattern = [0, 0.35, 0.85, 0.55, 0, 0.35, 0.85, 0.55, 0, 0.35, 0.85, 0.55, 0, 0.35, 0.85, 0.55];
    const rumbleStruct = rumblePattern.map((w) => (w > 0 ? '1' : '~')).join(' ');
    const rumbleGainMini = rumblePattern.map((w) => (w > 0 ? fmt(w * (0.22 + rumble * 0.42)) : '~')).join(' ');
    layers.push(
      `s(${quoteSingle(bank)}).struct("${rumbleStruct}").n(${sampleIndex})` +
        `.lpf(${fmt(70 + rumbleTone * 150)}).lpq(2).decay(${fmt(0.16 + rumble * 0.24)}).gain("${rumbleGainMini}")`,
    );
  }

  const body = layers.length === 1 ? layers[0] : `stack(\n  ${layers.join(',\n  ')}\n)`;
  return wrapWithNodeMeta(body, node, false, meta.swing, !options.display);
}

interface HatLevels {
  readonly closedIndex: number;
  readonly openIndex: number;
  readonly openness: number;
  readonly movement: number;
  readonly brightness: number;
}

function hatFillGain(openness: number): string {
  return fmt((0.6 + openness * 0.25) * HAT_LEVEL);
}

function buildEuclidHatBody(node: HiHatSoundNode, levels: HatLevels, options: VoiceCompileOptions): string | null {
  const { params } = node;
  const rawSteps = Math.round(params.euclideanSteps);
  const rawHits = Math.round(params.euclideanHits);
  if (!Number.isFinite(rawSteps) || rawSteps <= 0 || !Number.isFinite(rawHits) || rawHits <= 0) return null;
  const eSteps = Math.max(1, rawSteps);
  const hits = clampInt(rawHits, 1, eSteps);
  const rot = ((Math.round(Number.isFinite(params.euclideanRotate) ? params.euclideanRotate : 0) % eSteps) + eSteps) % eSteps;
  const closedOpenBlend = clamp(params.closedOpenBlend, 0, 1);
  const rowCount = grooveRowCount(options.stageBars);
  const period = fillPeriodBars(options.stageBars);

  const closedGain = (0.55 + levels.movement * 0.25) * HAT_LEVEL;
  const closedGainMini = buildBarRows(rowCount, 16, (bar, i) => fmt(closedGain * humanizeFactor(node.id, bar, i)));
  const layers = [
    `s('t909_ch').struct("x(${hits},${eSteps},${rot})").n(${levels.closedIndex}).gain("${closedGainMini}")`,
  ];
  if (levels.openness >= 0.35 || closedOpenBlend >= 0.45) {
    const openHits = Math.max(1, Math.floor(hits / 3));
    const openRot = (rot + 2) % eSteps;
    layers.push(
      `s('t909_oh').struct("x(${openHits},${eSteps},${openRot})").n(${levels.openIndex}).gain(${fmt((0.35 + levels.openness * 0.42) * HAT_LEVEL)})`,
    );
  }
  if (period > 0) {
    const fillAt = fillStep(16);
    const fillStruct = buildBarRows(rowCount, 16, (bar, i) => (isFillBar(bar, period) && i === fillAt ? '1' : '~'));
    layers.push(`s('t909_oh').struct("${fillStruct}").n(${levels.openIndex}).gain(${hatFillGain(levels.openness)})`);
  }
  return layers.length === 1 ? layers[0] : `stack(\n  ${layers.join(',\n  ')}\n)`;
}

function buildStepHatBody(node: HiHatSoundNode, levels: HatLevels, options: VoiceCompileOptions): string {
  const { params } = node;
  const steps = params.steps;
  const openMetric = levels.openness * 0.6 + clamp(params.closedOpenBlend, 0, 1) * 0.4;
  const useOpenForAccent = openMetric >= 0.35;
  const ghosts = levels.movement >= HAT_GHOST_MIN_MOVEMENT;
  const rowCount = grooveRowCount(options.stageBars);
  const period = fillPeriodBars(options.stageBars);
  const fillAt = fillStep(steps.length);

  type HatCell = { s: string; n: number; gain: number } | null;
  const cellAt = (bar: number, i: number): HatCell => {
    const v = steps[i];
    const human = humanizeFactor(node.id, bar, i);
    if (isFillBar(bar, period) && i === fillAt) {
      return { s: 't909_oh', n: levels.openIndex, gain: (0.6 + levels.openness * 0.25) * HAT_LEVEL };
    }
    if (v >= 2) {
      const open = useOpenForAccent;
      return {
        s: open ? 't909_oh' : 't909_ch',
        n: open ? levels.openIndex : levels.closedIndex,
        gain: (0.74 + levels.brightness * 0.22) * HAT_LEVEL * human,
      };
    }
    if (v > 0) return { s: 't909_ch', n: levels.closedIndex, gain: (0.38 + levels.movement * 0.24) * HAT_LEVEL * human };
    if (ghosts && isHatGhostSlot(node.id, bar, i)) {
      return { s: 't909_ch', n: levels.closedIndex, gain: HAT_GHOST_GAIN * HAT_LEVEL * human };
    }
    return null;
  };

  const sMini = buildBarRows(rowCount, steps.length, (bar, i) => cellAt(bar, i)?.s ?? '~');
  const nMini = buildBarRows(rowCount, steps.length, (bar, i) => {
    const cell = cellAt(bar, i);
    return cell ? String(cell.n) : '~';
  });
  const gMini = buildBarRows(rowCount, steps.length, (bar, i) => {
    const cell = cellAt(bar, i);
    return cell ? fmt(cell.gain) : '~';
  });
  return `s("${sMini}").n("${nMini}").gain("${gMini}")`;
}

export function buildHiHatVoice(node: HiHatSoundNode, meta: PatchMeta, options: VoiceCompileOptions): string {
  const { params } = node;
  const levels: HatLevels = {
    closedIndex: clampInt(params.closedIndex, 0, TECHNO_SAMPLE_MAP.t909_ch.length - 1),
    openIndex: clampInt(params.openIndex, 0, TECHNO_SAMPLE_MAP.t909_oh.length - 1),
    openness: clamp(params.openness, 0, 1),
    movement: clamp(params.movement, 0, 1),
    brightness: clamp(params.brightness, 0, 1),
  };

  let body: string;
  let gridLength = 16;
  if (params.euclideanEnabled) {
    const euclid = buildEuclidHatBody(node, levels, options);
    if (euclid === null) return 'silence';
    body = euclid;
  } else {
    if (isEmptyGrid(params.steps)) return 'silence';
    body = buildStepHatBody(node, levels, options);
    gridLength = params.steps.length;
  }

  const hpTrim = clamp(params.hpTrim, 0, 1);
  body +=
    `.hpf(${fmt(180 + hpTrim * 1800)}).lpf(${fmt(4000 + levels.brightness * 11000)})` +
    hatDecayDrift(0.06 + levels.openness * 0.24);

  const width = hatPanWidth(params.stereoDrift);
  if (width > 0.01) body += `.pan("${panRowMini(gridLength, width)}")`;

  return wrapWithNodeMeta(body, node, true, meta.swing, !options.display);
}

interface SnareCell {
  readonly struct: string;
  readonly gain: string;
}

function buildSnareRows(node: SnareSoundNode, options: VoiceCompileOptions): { struct: string; gain: string; pan: string } {
  const { params } = node;
  const steps = params.steps;
  const fill = clamp(params.fill, 0, 1);
  const snapScale = (0.68 + clamp(params.snap, 0, 1) * 0.32) * SNARE_LEVEL;
  const rowCount = grooveRowCount(options.stageBars);
  const period = fill >= SNARE_FILL_MIN ? fillPeriodBars(options.stageBars) : 0;
  const ghosts = fill >= SNARE_GHOST_MIN;
  const fillAt = fillStep(steps.length);
  const g = (base: number): string => fmt(base * snapScale);

  const cellAt = (bar: number, i: number): SnareCell | null => {
    const v = steps[i];
    if (isFillBar(bar, period)) {
      // Flam into the last beat: a grace note just before step 14, then 14 and 15 both hit.
      if (i === fillAt - 1 && !(v > 0)) return { struct: '[~@3 1]', gain: `[~@3 ${g(SNARE_GRACE_GAIN)}]` };
      if (i === fillAt) return { struct: '1', gain: g(0.92) };
      if (i === fillAt + 1 && !(v > 0)) return { struct: '1', gain: g(0.6) };
    }
    if (v > 0) return { struct: '1', gain: g(v >= 2 ? 0.92 : 0.45 + fill * 0.25) };
    if (ghosts && isSnareGhostSlot(i, steps.length)) return { struct: '1', gain: g(SNARE_GHOST_GAIN) };
    return null;
  };

  const width = snarePanWidth(params.soundKind);
  const panAt = (bar: number, i: number): string => {
    if (!cellAt(bar, i)) return '~';
    let hitIndex = 0;
    for (let k = 0; k < i; k += 1) if (cellAt(bar, k)) hitIndex += 1;
    const side = (hitIndex + bar) % 2 === 0 ? -1 : 1;
    return fmt(0.5 + side * width);
  };

  return {
    struct: buildBarRows(rowCount, steps.length, (bar, i) => cellAt(bar, i)?.struct ?? '~'),
    gain: buildBarRows(rowCount, steps.length, (bar, i) => cellAt(bar, i)?.gain ?? '~'),
    pan: width > 0.01 ? buildBarRows(rowCount, steps.length, panAt) : '',
  };
}

export function buildSnareVoice(node: SnareSoundNode, meta: PatchMeta, options: VoiceCompileOptions): string {
  const { params } = node;
  if (isEmptyGrid(params.steps)) return 'silence';

  const bank = SNARE_BANK_MAP[params.soundKind] ?? 't909_cp';
  const maxIndex = Math.max(0, (TECHNO_SAMPLE_MAP[bank]?.length ?? 1) - 1);
  const sampleIndex = clampInt(params.sampleIndex, 0, maxIndex);
  const snap = clamp(params.snap, 0, 1);
  const space = clamp(params.space, 0, 1);
  const fill = clamp(params.fill, 0, 1);
  const bpTone = clamp(params.bpTone, 0, 1);
  const pitch = clamp(params.pitch, 0, 1);

  let body: string;
  let panPart = '';
  if (params.autoBuildRoll && options.stageBars >= 4) {
    // The roll is the fill: a plain backbeat, then 8ths, then 16ths over the last two bars.
    const structMini = params.steps.map((v) => (v > 0 ? '1' : '~')).join(' ');
    const gainMini = params.steps
      .map((v) => (v > 0 ? fmt((v >= 2 ? 0.92 : 0.45 + fill * 0.25) * (0.68 + snap * 0.32) * SNARE_LEVEL) : '~'))
      .join(' ');
    const baseLayer = `s(${quoteSingle(bank)}).struct("${structMini}").gain("${gainMini}")`;
    const baseBars = Math.max(1, Math.round(options.stageBars) - 2);
    const roll2Gains = Array.from({ length: 8 }, (_, i) => fmt((0.45 + (i / 7) * 0.45) * SNARE_LEVEL)).join(' ');
    const roll4Gains = Array.from({ length: 16 }, (_, i) => fmt((0.45 + (i / 15) * 0.52) * SNARE_LEVEL)).join(' ');
    const roll2Layer = `s(${quoteSingle(bank)}).struct("1*8").gain("${roll2Gains}")`;
    const roll4Layer = `s(${quoteSingle(bank)}).struct("1*16").gain("${roll4Gains}")`;
    body = `arrange(\n  [${baseBars}, ${baseLayer}],\n  [1, ${roll2Layer}],\n  [1, ${roll4Layer}]\n)`;
  } else {
    const rows = buildSnareRows(node, options);
    body = `s(${quoteSingle(bank)}).struct("${rows.struct}").gain("${rows.gain}")`;
    if (rows.pan) panPart = `.pan("${rows.pan}")`;
  }

  body +=
    `.n(${sampleIndex})` +
    `.bpf(${fmt(480 + bpTone * 2800)}).bpq(${fmt(0.7 + snap * 1.8)})` +
    snareSpeedChain(params.soundKind, 0.65 + pitch * 0.7) +
    `.decay(${fmt(0.12 + (1 - snap) * 0.28)})` +
    panPart;

  if (space > 0.02) body += `.room(${fmt(space * 0.5)})`;

  return wrapWithNodeMeta(body, node, true, meta.swing, !options.display);
}
