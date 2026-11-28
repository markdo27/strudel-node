import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** A fake engine that follows the real contract: stop() during a pending start wins. */
const engine = vi.hoisted(() => {
  const state = { playing: false, stopped: false, ignoreStop: false };
  let releaseStart: () => void = () => undefined;
  return {
    state,
    release: () => releaseStart(),
    start: vi.fn(
      () =>
        new Promise<void>((resolve) => {
          state.stopped = false;
          releaseStart = () => {
            if (!state.stopped || state.ignoreStop) state.playing = true;
            resolve();
          };
        }),
    ),
    stop: vi.fn(() => {
      state.stopped = true;
      state.playing = false;
    }),
    isPlaying: vi.fn(() => state.playing),
    syncDocument: vi.fn(),
  };
});

vi.mock('../../src/audio/live-engine', () => ({ liveEngine: engine }));

import { togglePlayback } from '../../src/components/playback';
import { getTransportSnapshot } from '../../src/components/visual-bus';
import { usePatchStore } from '../../src/store/usePatchStore';

describe('togglePlayback', () => {
  beforeEach(() => {
    engine.state.playing = false;
    engine.state.stopped = false;
    engine.state.ignoreStop = false;
    engine.start.mockClear();
    engine.stop.mockClear();
    engine.syncDocument.mockClear();
    usePatchStore.getState().clearToast();
  });

  afterEach(async () => {
    // Leave the module-level token and the visual bus in a stopped state for the next test.
    if (getTransportSnapshot().starting || engine.state.playing) await togglePlayback();
  });

  it('Stop pressed while Play is still loading means no playback once loading finishes', async () => {
    const pendingStart = togglePlayback();
    expect(getTransportSnapshot().starting).toBe(true);

    await togglePlayback();
    expect(engine.stop).toHaveBeenCalledTimes(1);
    expect(getTransportSnapshot().starting).toBe(false);

    engine.release();
    await pendingStart;

    expect(engine.state.playing).toBe(false);
    expect(engine.syncDocument).not.toHaveBeenCalled();
    expect(getTransportSnapshot().starting).toBe(false);
    expect(usePatchStore.getState().toast).toBeNull();
  });

  it('stops a late start that ignored the earlier Stop', async () => {
    engine.state.ignoreStop = true;
    const pendingStart = togglePlayback();
    await togglePlayback();

    engine.release();
    await pendingStart;

    expect(engine.stop).toHaveBeenCalledTimes(2);
    expect(engine.state.playing).toBe(false);
    expect(engine.syncDocument).not.toHaveBeenCalled();
  });

  it('a normal Play syncs edits made during loading and clears the loading state', async () => {
    const pendingStart = togglePlayback();
    engine.release();
    await pendingStart;

    expect(engine.state.playing).toBe(true);
    expect(engine.syncDocument).toHaveBeenCalledTimes(1);
    expect(getTransportSnapshot().starting).toBe(false);
  });
});
