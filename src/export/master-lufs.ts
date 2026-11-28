// SPDX-License-Identifier: AGPL-3.0-or-later
// BS.1770 K-weighting and gating adapted from dollyzoom/src/audio/master.ts.

export const PEAK_CEILING = 10 ** (-1 / 20);
interface Biquad { b0: number; b1: number; b2: number; a1: number; a2: number }
function kWeighting(sr: number): [Biquad, Biquad] {
  const k = Math.tan(Math.PI * 1681.974450955533 / sr), vh = 10 ** (3.999843853973347 / 20), vb = vh ** 0.4996667741545416;
  const q = 0.7071752369554196, d = 1 + k / q + k * k;
  const shelf = { b0: (vh + vb * k / q + k * k) / d, b1: 2 * (k * k - vh) / d, b2: (vh - vb * k / q + k * k) / d,
    a1: 2 * (k * k - 1) / d, a2: (1 - k / q + k * k) / d };
  const h = Math.tan(Math.PI * 38.13547087602444 / sr), hq = 0.5003270373238773, hd = 1 + h / hq + h * h;
  return [shelf, { b0: 1, b1: -2, b2: 1, a1: 2 * (h * h - 1) / hd, a2: (1 - h / hq + h * h) / hd }];
}
class Filter {
  private x1 = 0; private x2 = 0; private y1 = 0; private y2 = 0;
  constructor(private c: Biquad) {}
  run(x: number): number {
    const y = this.c.b0 * x + this.c.b1 * this.x1 + this.c.b2 * this.x2 - this.c.a1 * this.y1 - this.c.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y; return y;
  }
}
const lufs = (energy: number) => energy > 0 ? -0.691 + 10 * Math.log10(energy) : -Infinity;
export function measureLufs(left: Float32Array, right: Float32Array, sampleRate: number): number {
  const [s, h] = kWeighting(sampleRate), filters = [new Filter(s), new Filter(h), new Filter(s), new Filter(h)];
  const hop = Math.max(1, Math.round(sampleRate / 10)), sub: number[] = [];
  let energy = 0, count = 0;
  for (let i = 0; i < left.length; i++) {
    const a = filters[1].run(filters[0].run(left[i])), b = filters[3].run(filters[2].run(right[i]));
    energy += a * a + b * b;
    if (++count === hop) { sub.push(energy / count); count = 0; energy = 0; }
  }
  if (count) sub.push(energy / count);
  const blocks: number[] = [];
  for (let i = 0; i + 4 <= sub.length; i++) blocks.push((sub[i] + sub[i + 1] + sub[i + 2] + sub[i + 3]) / 4);
  if (sub.length && sub.length < 4) blocks.push(sub.reduce((a, b) => a + b, 0) / sub.length);
  const absolute = blocks.filter(v => lufs(v) > -70);
  if (!absolute.length) return -Infinity;
  const relativeGate = lufs(absolute.reduce((a, b) => a + b, 0) / absolute.length) - 10;
  const gated = absolute.filter(v => lufs(v) >= relativeGate);
  return lufs(gated.reduce((a, b) => a + b, 0) / gated.length);
}
function peakAt(x: Float32Array, i: number): number {
  const a = x[Math.max(0, i - 1)] ?? 0, b = x[i] ?? 0, c = x[Math.min(x.length - 1, i + 1)] ?? 0, d = x[Math.min(x.length - 1, i + 2)] ?? 0;
  let peak = Math.abs(b);
  for (const t of [0.25, 0.5, 0.75]) peak = Math.max(peak, Math.abs(b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))));
  return peak;
}
/** Four-times cubic intersample peak estimate, including the physical start/end boundaries. */
export function truePeak(left: Float32Array, right: Float32Array): number {
  let peak = 0;
  for (let i = 0; i < left.length; i++) peak = Math.max(peak, peakAt(left, i), peakAt(right, i));
  return peak;
}

/** Keeps stems untouched; only the optional reference master receives loudness/peak treatment. */
export function masterToLufs(channels: [Float32Array, Float32Array], sampleRate: number, targetLufs = -14): [Float32Array, Float32Array] {
  if (channels[0].length !== channels[1].length) throw new Error('Stereo channels must have equal lengths.');
  if (!Number.isFinite(sampleRate) || sampleRate < 8000) throw new Error('Invalid mastering sample rate.');
  if (!Number.isFinite(targetLufs)) throw new Error('Invalid loudness target.');
  const left = Float32Array.from(channels[0], v => Number.isFinite(v) ? v : 0);
  const right = Float32Array.from(channels[1], v => Number.isFinite(v) ? v : 0);
  const measured = measureLufs(left, right, sampleRate);
  if (!Number.isFinite(measured)) return [left.fill(0), right.fill(0)];
  const makeup = Math.min(1000, 10 ** ((targetLufs - measured) / 20));
  for (let i = 0; i < left.length; i++) { left[i] *= makeup; right[i] *= makeup; }
  // A linked look-ahead envelope reduces peaks before they occur; recovery is 120 ms.
  const lookahead = Math.max(1, Math.round(sampleRate * 0.005));
  const block = Math.max(1, Math.round(sampleRate * 0.001));
  const count = Math.ceil(left.length / block), peaks = new Float32Array(count);
  for (let i = 0; i < left.length; i++) peaks[Math.floor(i / block)] = Math.max(peaks[Math.floor(i / block)], peakAt(left, i), peakAt(right, i));
  let gain = 1;
  const recovery = Math.exp(-1 / (sampleRate * 0.12));
  for (let i = 0; i < left.length; i++) {
    const first = Math.floor(i / block), last = Math.min(count - 1, Math.ceil((i + lookahead) / block));
    let peak = 0;
    for (let j = first; j <= last; j++) peak = Math.max(peak, peaks[j]);
    const required = peak > PEAK_CEILING ? PEAK_CEILING / peak : 1;
    gain = Math.min(required, 1 - (1 - gain) * recovery);
    left[i] *= gain; right[i] *= gain;
  }
  const peak = truePeak(left, right);
  if (peak > PEAK_CEILING) {
    const safety = PEAK_CEILING / peak;
    for (let i = 0; i < left.length; i++) { left[i] *= safety; right[i] *= safety; }
  }
  return [left, right];
}
