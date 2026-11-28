// SPDX-License-Identifier: AGPL-3.0-or-later

/** Stereo signed 16-bit PCM. Invalid samples become silence, never invalid PCM. */
export function encodeStereoWav16(left: Float32Array, right: Float32Array, sampleRate: number): Uint8Array {
  if (left.length !== right.length) throw new Error('Stereo channels must have equal lengths.');
  if (!Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 192000) throw new Error('Invalid WAV sample rate.');
  const dataSize = left.length * 4;
  if (dataSize > 0xffffffff - 36) throw new Error('This WAV exceeds the RIFF size limit. Export a shorter song.');
  const result = new Uint8Array(44 + dataSize);
  const view = new DataView(result.buffer);
  const text = (offset: number, value: string) => { for (let i = 0; i < value.length; i++) result[offset + i] = value.charCodeAt(i); };
  text(0, 'RIFF'); view.setUint32(4, 36 + dataSize, true); text(8, 'WAVE'); text(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 2, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 4, true);
  view.setUint16(32, 4, true); view.setUint16(34, 16, true); text(36, 'data'); view.setUint32(40, dataSize, true);
  const pcm = (value: number) => {
    const safe = Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;
    return Math.round(safe * (safe < 0 ? 32768 : 32767));
  };
  for (let i = 0; i < left.length; i++) {
    view.setInt16(44 + i * 4, pcm(left[i]), true);
    view.setInt16(46 + i * 4, pcm(right[i]), true);
  }
  return result;
}
