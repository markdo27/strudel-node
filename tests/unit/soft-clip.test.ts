import { describe, expect, it } from 'vitest';
import {
  SOFT_CLIP_CEILING,
  SOFT_CLIP_CEILING_DB,
  SOFT_CLIP_INPUT_RANGE,
  SOFT_CLIP_KNEE_RATIO,
  buildBrickwallCurve,
  buildSoftClipCurve,
  softClipSample,
} from '../../src/audio/soft-clip';

describe('soft clip', () => {
  it('keeps the ceiling under -1 dBFS', () => {
    expect(SOFT_CLIP_CEILING_DB).toBeLessThanOrEqual(-1);
    expect(SOFT_CLIP_CEILING).toBeCloseTo(10 ** (SOFT_CLIP_CEILING_DB / 20), 6);
  });

  it('is a straight wire below the knee', () => {
    const knee = SOFT_CLIP_CEILING * SOFT_CLIP_KNEE_RATIO;
    for (const x of [0, 0.1, -0.2, knee * 0.99, -knee * 0.99]) {
      expect(softClipSample(x)).toBeCloseTo(x, 9);
    }
  });

  it('never reaches the ceiling, even at +12 dBFS and beyond', () => {
    for (const x of [0.6, 0.9, 1, 2, 4, 40, -1, -4, -40]) {
      expect(Math.abs(softClipSample(x))).toBeLessThanOrEqual(SOFT_CLIP_CEILING);
    }
    expect(softClipSample(Number.NaN)).toBe(0);
    expect(softClipSample(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('is odd and monotonic', () => {
    let prev = -Infinity;
    for (let x = -3; x <= 3; x += 0.01) {
      const y = softClipSample(x);
      expect(y).toBeGreaterThanOrEqual(prev);
      expect(softClipSample(-x)).toBeCloseTo(-y, 9);
      prev = y;
    }
  });

  it('builds curves whose every point stays inside the ceiling', () => {
    const soft = buildSoftClipCurve();
    const wall = buildBrickwallCurve();
    let softPeak = 0;
    let wallPeak = 0;
    for (let i = 0; i < soft.length; i++) {
      softPeak = Math.max(softPeak, Math.abs(soft[i]));
      wallPeak = Math.max(wallPeak, Math.abs(wall[i]));
    }
    expect(softPeak).toBeLessThanOrEqual(SOFT_CLIP_CEILING);
    expect(wallPeak).toBeCloseTo(SOFT_CLIP_CEILING, 6);
    // The centre of the curve is zero in, zero out.
    expect(soft[(soft.length - 1) / 2]).toBeCloseTo(0, 9);
    // A quiet input maps through unchanged: curve index for 0.25 real units.
    const idx = Math.round(((0.25 / SOFT_CLIP_INPUT_RANGE + 1) / 2) * (soft.length - 1));
    expect(soft[idx]).toBeCloseTo(0.25, 3);
    expect(wall[idx]).toBeCloseTo(0.25, 3);
  });
});
