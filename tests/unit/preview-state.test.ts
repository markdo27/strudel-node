import { describe, expect, it, vi } from 'vitest';
import {
  MIN_PREVIEW_LEAD_SEC,
  PREVIEW_TAIL_SEC,
  alignPreviewToSong,
  createPreviewState,
  scheduleAhead,
  type PreviewTimers,
} from '../../src/audio/preview-state';

/** Timers the test runs by hand: advance(ms) fires everything due. */
function manualTimers(): PreviewTimers & { advance: (ms: number) => void; pending: () => number } {
  let now = 0;
  let nextId = 1;
  const queue = new Map<number, { at: number; callback: () => void }>();
  return {
    set(callback, ms) {
      const id = nextId++;
      queue.set(id, { at: now + ms, callback });
      return id;
    },
    clear(handle) {
      queue.delete(handle as number);
    },
    advance(ms) {
      now += ms;
      const due = [...queue.entries()].filter(([, entry]) => entry.at <= now).sort((a, b) => a[1].at - b[1].at);
      for (const [id, entry] of due) {
        queue.delete(id);
        entry.callback();
      }
    },
    pending: () => queue.size,
  };
}

describe('preview state', () => {
  it('goes loading, then playing, then clears by itself after the bar and a short tail', () => {
    const timers = manualTimers();
    const state = createPreviewState(timers);
    const seen: string[] = [];
    state.subscribe(() => seen.push(`${state.get().key}:${state.get().phase}`));

    state.begin('kick-a');
    expect(state.get()).toEqual({ key: 'kick-a', phase: 'loading' });
    state.scheduled(2);
    expect(state.get().phase).toBe('playing');

    timers.advance(2000);
    expect(state.get().phase).toBe('playing');
    timers.advance(PREVIEW_TAIL_SEC * 1000);
    expect(state.get()).toEqual({ key: null, phase: 'idle' });
    expect(seen).toEqual(['kick-a:loading', 'kick-a:playing', 'null:idle']);
  });

  it('keeps one preview at a time: a new row replaces the last and the old timer cannot end it', () => {
    const timers = manualTimers();
    const state = createPreviewState(timers);
    const first = state.begin('kick-a');
    state.scheduled(1);
    const second = state.begin('bass-b');
    state.scheduled(3);

    timers.advance(1500);
    expect(state.get()).toEqual({ key: 'bass-b', phase: 'playing' });
    state.end(first);
    expect(state.get().key).toBe('bass-b');
    state.end(second);
    expect(state.get().phase).toBe('idle');
    expect(timers.pending()).toBe(0);
  });

  it('settle ends a preview the engine never scheduled, and leaves a playing one alone', () => {
    const state = createPreviewState(manualTimers());
    const silent = state.begin('fx-row');
    state.settle(silent);
    expect(state.get().phase).toBe('idle');

    const real = state.begin('kick-a');
    state.scheduled(1);
    state.settle(real);
    expect(state.get().phase).toBe('playing');
  });

  it('ignores a scheduled report after the preview was stopped', () => {
    const timers = manualTimers();
    const state = createPreviewState(timers);
    state.begin('kick-a');
    state.end();
    state.scheduled(1);
    expect(state.get().phase).toBe('idle');
    expect(timers.pending()).toBe(0);
  });

  it('caps a bad or huge length so a row never stays lit for ever', () => {
    const timers = manualTimers();
    const state = createPreviewState(timers);
    state.begin('pad-a');
    state.scheduled(Number.POSITIVE_INFINITY);
    timers.advance(PREVIEW_TAIL_SEC * 1000);
    expect(state.get().phase).toBe('idle');

    state.begin('pad-b');
    state.scheduled(10_000);
    timers.advance(13_000);
    expect(state.get().phase).toBe('idle');
  });

  it('a listener that throws does not stop the others', () => {
    const state = createPreviewState(manualTimers());
    const good = vi.fn();
    state.subscribe(() => {
      throw new Error('broken');
    });
    const unsubscribe = state.subscribe(good);
    state.begin('kick-a');
    expect(good).toHaveBeenCalledTimes(1);
    unsubscribe();
    state.end();
    expect(good).toHaveBeenCalledTimes(1);
  });
});

describe('scheduleAhead', () => {
  it('hands notes over shortly before they sound and can call off the rest', () => {
    const timers = manualTimers();
    let audioNow = 0;
    const fired: number[] = [];
    const events = [0.05, 0.5, 1.0].map((at) => ({ at, fire: () => fired.push(at) }));

    const cancel = scheduleAhead(events, () => audioNow, timers, 0.1);
    expect(fired).toEqual([0.05]);

    audioNow = 0.4;
    timers.advance(400);
    expect(fired).toEqual([0.05, 0.5]);

    cancel();
    timers.advance(1000);
    expect(fired).toEqual([0.05, 0.5]);
    expect(timers.pending()).toBe(0);
  });
});

describe('alignPreviewToSong', () => {
  const cps = 0.5; // 120 BPM: one bar is 2 s, one beat 0.5 s

  it('starts on the next beat of the song, in the same place in the bar', () => {
    const clock = { now: () => 5.3, cps, latency: 0.1, num_cycles_at_cps_change: 0, seconds_at_cps_change: 0 };
    // Cycle 5.3 sounds at 10.6 + latency; audio "now" is the time cycle 5.3 sounds.
    const nowSec = 5.3 / cps + 0.1;
    const start = alignPreviewToSong(clock, cps, nowSec);
    expect(start.fromCycle).toBeCloseTo(5.5);
    expect(start.leadSec).toBeCloseTo(0.4);
  });

  it('skips to the following beat when the next one is too close to reach', () => {
    const clock = { now: () => 5.49, cps, latency: 0.1, num_cycles_at_cps_change: 0, seconds_at_cps_change: 0 };
    const nowSec = 5.49 / cps + 0.1;
    const start = alignPreviewToSong(clock, cps, nowSec);
    expect(start.fromCycle).toBeCloseTo(5.75);
    expect(start.leadSec).toBeGreaterThanOrEqual(MIN_PREVIEW_LEAD_SEC);
  });

  it('falls back to an estimate when the clock does not share its formula', () => {
    const start = alignPreviewToSong({ now: () => 2.1 }, cps, 100);
    expect(start.fromCycle).toBeCloseTo(2.25);
    expect(start.leadSec).toBeCloseTo(0.3 + 0.05);
  });

  it('never returns a past start for a clock that reports nonsense', () => {
    const start = alignPreviewToSong({ now: () => Number.NaN, cps: -1 }, cps, 3);
    expect(start.fromCycle).toBeGreaterThanOrEqual(0);
    expect(start.leadSec).toBeGreaterThanOrEqual(MIN_PREVIEW_LEAD_SEC);
  });
});
