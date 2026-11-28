import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LEVEL_DECAY_TAU_SEC,
  PULSE_DECAY_SEC,
  createSoundTypeLookup,
  createVoiceMeters,
  hitLevel01,
} from '../../src/audio/voice-meters';
import { AUDIO_TICK_MS, createTransportClock } from '../../src/audio/transport-clock';

describe('voice meters', () => {
  it('lights a sound when its scheduled hit comes due, then decays', () => {
    const meters = createVoiceMeters();
    meters.recordHit('kick', 1.0, 0.8);
    meters.update(0.9, 0.016);
    expect(meters.pulses.kick).toBeUndefined();
    expect(meters.levels.kick).toBeUndefined();

    meters.update(1.0, 0.016);
    expect(meters.pulses.kick).toBe(1);
    expect(meters.levels.kick).toBeCloseTo(0.8, 6);

    meters.update(1.1, 0.1);
    expect(meters.pulses.kick).toBeCloseTo(1 - 0.1 / PULSE_DECAY_SEC, 6);
    expect(meters.levels.kick).toBeCloseTo(0.8 * Math.exp(-0.1 / LEVEL_DECAY_TAU_SEC), 6);

    for (let i = 0; i < 60; i += 1) meters.update(1.2 + i * 0.1, 0.1);
    expect(meters.pulses.kick).toBeUndefined();
    expect(meters.levels.kick).toBe(0);
  });

  it('holds the loudest of simultaneous hits and keeps the same record objects', () => {
    const meters = createVoiceMeters();
    const { pulses, levels } = meters;
    meters.recordHit('hat', 0.5, 0.3);
    meters.recordHit('hat', 0.5, 0.9);
    meters.recordHit('hat', 0.5, 4);
    meters.update(0.5, 0.016);
    expect(meters.levels.hat).toBe(1);
    expect(meters.pulses).toBe(pulses);
    expect(meters.levels).toBe(levels);
  });

  it('keeps at most 32 pending hits per sound and clears on stop', () => {
    const meters = createVoiceMeters();
    for (let i = 0; i < 100; i += 1) meters.recordHit('acid', 10 + i, i === 0 ? 1 : 0.2);
    meters.update(1000, 0.016);
    // The loud first hit was dropped from the full buffer.
    expect(meters.levels.acid).toBeCloseTo(0.2, 6);
    meters.clear();
    expect(meters.levels).toEqual({});
    expect(meters.pulses).toEqual({});
  });

  it('scales a hit by gain x velocity against the sound type', () => {
    expect(hitLevel01('kick', { gain: 0.65 })).toBeCloseTo(1, 6);
    expect(hitLevel01('hihat', { gain: 0.85, velocity: 0.5 })).toBeCloseTo(0.25, 6);
    expect(hitLevel01(undefined, {})).toBe(1);
    expect(hitLevel01('darkPad', { gain: Number.NaN })).toBe(0);
  });

  it('looks sound types up per document without rescanning', () => {
    const lookup = createSoundTypeLookup();
    const doc = { nodes: [{ id: 'a', kind: 'sound', soundType: 'kick' }, { id: 'm', kind: 'master' }] };
    expect(lookup(doc, 'a')).toBe('kick');
    expect(lookup(doc, 'm')).toBeUndefined();
    expect(lookup(null, 'a')).toBeUndefined();
    expect(lookup({ nodes: [{ id: 'a', kind: 'sound', soundType: 'hihat' }] }, 'a')).toBe('hihat');
  });
});

describe('transport clock', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('ticks audio on an interval even when animation frames never arrive', () => {
    vi.useFakeTimers();
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const onAudioTick = vi.fn();
    const onVisualFrame = vi.fn();
    const clock = createTransportClock({ onAudioTick, onVisualFrame });
    clock.start();
    vi.advanceTimersByTime(AUDIO_TICK_MS * 40);
    expect(onAudioTick).toHaveBeenCalledTimes(40);
    expect(onVisualFrame).not.toHaveBeenCalled();
    clock.stop();
    expect(clock.isRunning()).toBe(false);
    vi.advanceTimersByTime(AUDIO_TICK_MS * 10);
    expect(onAudioTick).toHaveBeenCalledTimes(40);
  });

  it('paints on a timeout when there is no requestAnimationFrame', () => {
    vi.useFakeTimers();
    vi.stubGlobal('requestAnimationFrame', undefined);
    const onVisualFrame = vi.fn();
    const clock = createTransportClock({ onAudioTick: vi.fn(), onVisualFrame, visualFallbackMs: 10 });
    clock.start();
    clock.start();
    vi.advanceTimersByTime(55);
    expect(onVisualFrame).toHaveBeenCalledTimes(5);
    clock.stop();
    vi.advanceTimersByTime(50);
    expect(onVisualFrame).toHaveBeenCalledTimes(5);
  });
});
