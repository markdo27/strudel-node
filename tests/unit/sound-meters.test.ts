import { describe, expect, it, vi } from 'vitest';
import { createSoundMeters } from '../../src/audio/sound-meters';

function fixture() {
  const analysers: Array<{ samples: number[]; buffers: Float32Array[]; disconnect: ReturnType<typeof vi.fn> }> = [];
  const splitters: Array<{ connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }> = [];
  const ctx = {
    createChannelSplitter: vi.fn(() => {
      const node = { connect: vi.fn(), disconnect: vi.fn() };
      splitters.push(node);
      return node;
    }),
    createAnalyser: vi.fn(() => {
      const node = { fftSize: 0, samples: [] as number[], buffers: [] as Float32Array[],
        disconnect: vi.fn(), getFloatTimeDomainData(buffer: Float32Array) {
          this.buffers.push(buffer);
          buffer.fill(0);
          buffer.set(this.samples);
        } };
      analysers.push(node);
      return node;
    }),
  };
  const source = { connect: vi.fn(), disconnect: vi.fn() };
  const meters = createSoundMeters(ctx as unknown as BaseAudioContext);
  return { meters, ctx, source, analysers, splitters };
}

describe('measured sound meters', () => {
  it('reads PCM peaks with silence independent of any scheduled notes', () => {
    const { meters, source, analysers } = fixture();
    meters.attach('kick', source as unknown as AudioNode);
    expect(meters.read(0.016)).toEqual({ kick: 0 });
    analysers[0].samples = [0.1, -0.65, 0.2];
    expect(meters.read(0.016).kick).toBeCloseTo(0.65);
    analysers[0].samples = [];
    expect(meters.read(0.3).kick).toBeCloseTo(0.65 / Math.E);
    for (let i = 0; i < 20; i++) meters.read(0.3);
    expect(meters.levels.kick).toBe(0);
  });

  it('measures the loudest stereo channel without summing anti-phase channels', () => {
    const { meters, source, analysers, splitters } = fixture();
    meters.attach('pad', source as unknown as AudioNode);
    analysers[0].samples = [0.8, -0.8];
    analysers[1].samples = [-0.8, 0.8];
    expect(meters.read(0.016).pad).toBeCloseTo(0.8);
    expect(splitters[0].connect).toHaveBeenCalledWith(analysers[0], 0);
    expect(splitters[0].connect).toHaveBeenCalledWith(analysers[1], 1);
    analysers[1].samples = [1.25];
    expect(meters.read(0.016).pad).toBe(1.25);
  });

  it('reuses buffers, clears on reset, and releases all nodes on replacement/teardown', () => {
    const { meters, source, analysers, splitters } = fixture();
    meters.attach('kick', source as unknown as AudioNode);
    const record = meters.read(0.016);
    analysers[0].samples = [0.4];
    expect(meters.read(0.016)).toBe(record);
    expect(analysers[0].buffers[0]).toBe(analysers[0].buffers[1]);
    meters.reset();
    expect(meters.levels.kick).toBe(0);
    meters.attach('kick', source as unknown as AudioNode);
    expect(analysers[0].disconnect).toHaveBeenCalledTimes(1);
    expect(splitters[0].disconnect).toHaveBeenCalledTimes(1);
    expect(source.disconnect).toHaveBeenCalledWith(splitters[0]);
    meters.clear();
    expect(meters.levels).toEqual({});
    expect(analysers.every((a) => a.disconnect.mock.calls.length === 1)).toBe(true);
    expect(meters.read(0.016)).toEqual({});
  });
});
