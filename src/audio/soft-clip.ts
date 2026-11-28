// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Master soft clipper plus a brickwall stage.
 *
 * The soft clipper is linear up to a knee, then bends with tanh toward the ceiling, so peaks
 * are rounded instead of squared off. It runs at 4x oversampling to keep the bend from folding
 * back as aliasing. A clamp at the same ceiling follows, also at 4x: a clamp at the base rate
 * leaves the inter-sample peaks it squares off about 1 dB over the ceiling. Its own down-sampling
 * filter can ring a few tenths of a dB past the ceiling, which the -2 dBFS ceiling absorbs, so
 * the true peak stays under -1 dBTP.
 */

/** Output ceiling of the master, in dBFS. Leaves room for inter-sample peaks to stay under -1 dBTP. */
export const SOFT_CLIP_CEILING_DB = -2.0;
export const SOFT_CLIP_CEILING = 10 ** (SOFT_CLIP_CEILING_DB / 20);
/** Below this share of the ceiling the clipper is a straight wire. */
export const SOFT_CLIP_KNEE_RATIO = 0.6;
/** Input range the curve covers (+12 dBFS). Anything louder sits on the curve end, which is the ceiling. */
export const SOFT_CLIP_INPUT_RANGE = 4;
const CURVE_POINTS = 8193;

/** The soft clip transfer function for one sample. Odd, monotonic, |y| <= ceiling. */
export function softClipSample(
  x: number,
  ceiling = SOFT_CLIP_CEILING,
  kneeRatio = SOFT_CLIP_KNEE_RATIO,
): number {
  if (!Number.isFinite(x)) return 0;
  const knee = ceiling * kneeRatio;
  const mag = Math.abs(x);
  if (mag <= knee) return x;
  const span = ceiling - knee;
  const bent = knee + span * Math.tanh((mag - knee) / span);
  return Math.sign(x) * bent;
}

/** Curve for a WaveShaper fed through a 1 / SOFT_CLIP_INPUT_RANGE pre-gain. */
export function buildSoftClipCurve(
  ceiling = SOFT_CLIP_CEILING,
  range = SOFT_CLIP_INPUT_RANGE,
): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(CURVE_POINTS);
  for (let i = 0; i < CURVE_POINTS; i++) {
    const u = (i * 2) / (CURVE_POINTS - 1) - 1;
    curve[i] = softClipSample(u * range, ceiling);
  }
  return curve;
}

/** Hard clamp at the ceiling, for a WaveShaper fed through the same pre-gain. */
export function buildBrickwallCurve(
  ceiling = SOFT_CLIP_CEILING,
  range = SOFT_CLIP_INPUT_RANGE,
): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(CURVE_POINTS);
  for (let i = 0; i < CURVE_POINTS; i++) {
    const u = (i * 2) / (CURVE_POINTS - 1) - 1;
    curve[i] = Math.max(-ceiling, Math.min(ceiling, u * range));
  }
  return curve;
}

export interface SoftClipStage {
  readonly input: GainNode;
  readonly output: AudioNode;
  disconnect(): void;
}

function safeDisconnect(node: AudioNode): void {
  try {
    node.disconnect();
  } catch {
    // Already disconnected
  }
}

/** input -> 1/range -> soft clip (4x) -> brickwall clamp -> x range -> output */
export function createSoftClipStage(ctx: BaseAudioContext): SoftClipStage {
  const input = ctx.createGain();
  input.gain.value = 1 / SOFT_CLIP_INPUT_RANGE;

  const softClip = ctx.createWaveShaper();
  softClip.curve = buildSoftClipCurve();
  softClip.oversample = '4x';

  // The shaper output is already in real units; scale back to the clamp's input range.
  const toClampRange = ctx.createGain();
  toClampRange.gain.value = 1 / SOFT_CLIP_INPUT_RANGE;

  const brickwall = ctx.createWaveShaper();
  brickwall.curve = buildBrickwallCurve();
  brickwall.oversample = '4x';

  input.connect(softClip);
  softClip.connect(toClampRange);
  toClampRange.connect(brickwall);

  return {
    input,
    output: brickwall,
    disconnect(): void {
      safeDisconnect(input);
      safeDisconnect(softClip);
      safeDisconnect(toClampRange);
      safeDisconnect(brickwall);
    },
  };
}
