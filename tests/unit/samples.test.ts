import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { TECHNO_SAMPLE_BASE_URL, TECHNO_SAMPLE_MAP } from '../../src/presets/sample-manifest';

function computePcm16Rms(wavBuf: Buffer): number {
  const dataOffset = 44;
  const byteLength = wavBuf.readUInt32LE(40);
  const sampleCount = Math.floor(Math.min(byteLength, wavBuf.length - dataOffset) / 2);
  if (sampleCount <= 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < sampleCount; i++) {
    const sample = wavBuf.readInt16LE(dataOffset + i * 2) / 32768;
    sumSq += sample * sample;
  }
  return Math.sqrt(sumSq / sampleCount);
}

describe('bundled Techno sample pack & AGPL metadata', () => {
  it('exports the exact 8 Techno bank keys and base URL', () => {
    expect(TECHNO_SAMPLE_BASE_URL).toBe('/samples/techno/');
    expect(Object.keys(TECHNO_SAMPLE_MAP).sort()).toEqual([
      't909_bd',
      't909_ch',
      't909_cp',
      't909_cr',
      't909_oh',
      't909_rm',
      'tind_bd',
      'tind_sd',
    ]);
    expect(TECHNO_SAMPLE_MAP.t909_bd.length).toBe(4);
    expect(TECHNO_SAMPLE_MAP.tind_bd.length).toBe(2);
    expect(TECHNO_SAMPLE_MAP.t909_ch.length).toBe(4);
    expect(TECHNO_SAMPLE_MAP.t909_oh.length).toBe(3);
    expect(TECHNO_SAMPLE_MAP.t909_cp.length).toBe(2);
    expect(TECHNO_SAMPLE_MAP.tind_sd.length).toBe(3);
    expect(TECHNO_SAMPLE_MAP.t909_rm.length).toBe(2);
    expect(TECHNO_SAMPLE_MAP.t909_cr.length).toBe(2);
  });

  it('ships all 22 valid 44.1kHz mono 16-bit RIFF WAVE files with non-zero RMS under 1.5 MB total', () => {
    const dir = path.resolve('public/samples/techno');
    const files = Object.values(TECHNO_SAMPLE_MAP).flat();
    expect(files.length).toBe(22);

    let totalBytes = 0;
    for (const rel of files) {
      const buf = fs.readFileSync(path.join(dir, rel));
      expect(buf.subarray(0, 4).toString('ascii')).toBe('RIFF');
      expect(buf.subarray(8, 12).toString('ascii')).toBe('WAVE');
      expect(buf.subarray(12, 16).toString('ascii')).toBe('fmt ');
      expect(buf.readUInt16LE(20)).toBe(1); // PCM
      expect(buf.readUInt16LE(22)).toBe(1); // Mono
      expect(buf.readUInt32LE(24)).toBe(44100); // 44.1kHz
      expect(buf.readUInt16LE(34)).toBe(16); // 16-bit
      expect(buf.subarray(36, 40).toString('ascii')).toBe('data');
      expect(buf.length).toBeGreaterThan(1000);

      const rms = computePcm16Rms(buf);
      expect(rms).toBeGreaterThan(0.005);

      totalBytes += buf.length;
    }

    expect(totalBytes).toBeLessThan(1.5 * 1024 * 1024);
  });

  it('declares AGPL-3.0-or-later in package.json and LICENSE', () => {
    const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
    expect(pkg.license).toBe('AGPL-3.0-or-later');
    expect(fs.readFileSync('LICENSE', 'utf8')).toContain('GNU AFFERO GENERAL PUBLIC LICENSE');
  });
});
