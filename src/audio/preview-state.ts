// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Which drawer row is previewing right now, so its play button can turn into a stop button and
 * clear itself when the bar has played. The live engine reports when the bar is scheduled; the
 * drawer starts and stops rows. One preview at a time: a new one replaces the last.
 */

export type PreviewPhase = 'idle' | 'loading' | 'playing';

export interface PreviewSnapshot {
  /** The drawer row (preset or kit id) that asked for the preview. */
  readonly key: string | null;
  readonly phase: PreviewPhase;
}

export interface PreviewTimers {
  set(callback: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export interface PreviewStateStore {
  get(): PreviewSnapshot;
  subscribe(listener: () => void): () => void;
  /** A row asks to preview. It shows as loading until the bar is scheduled. Returns its token. */
  begin(key: string): number;
  /** The engine scheduled the current preview: it plays for `seconds`, then clears by itself. */
  scheduled(seconds: number): void;
  /** The engine call for this token finished; a preview that never got scheduled ends here. */
  settle(token: number): void;
  /** Ends the preview with this token (an older token does nothing), or any preview without one. */
  end(token?: number): void;
}

/** A short tail after the last note so the row does not go dark while the sound still rings. */
export const PREVIEW_TAIL_SEC = 0.2;
/** Never keep a row lit longer than this, whatever the engine reports. */
const MAX_PREVIEW_SEC = 12;

const IDLE: PreviewSnapshot = Object.freeze({ key: null, phase: 'idle' });

const browserTimers: PreviewTimers = {
  set: (callback, ms) => setTimeout(callback, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export function createPreviewState(timers: PreviewTimers = browserTimers): PreviewStateStore {
  let snapshot: PreviewSnapshot = IDLE;
  let token = 0;
  let endTimer: unknown = null;
  const listeners = new Set<() => void>();

  const clearTimer = (): void => {
    if (endTimer !== null) timers.clear(endTimer);
    endTimer = null;
  };

  const publish = (next: PreviewSnapshot): void => {
    if (next.key === snapshot.key && next.phase === snapshot.phase) return;
    snapshot = next;
    for (const listener of listeners) {
      try {
        listener();
      } catch {
        // One broken listener must not keep the others stale.
      }
    }
  };

  const end = (which?: number): void => {
    if (which !== undefined && which !== token) return;
    clearTimer();
    publish(IDLE);
  };

  return {
    get: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    begin(key) {
      clearTimer();
      token += 1;
      publish({ key, phase: 'loading' });
      return token;
    },
    scheduled(seconds) {
      if (snapshot.phase === 'idle') return;
      clearTimer();
      const safe = Number.isFinite(seconds) ? Math.min(MAX_PREVIEW_SEC, Math.max(0, seconds)) : 0;
      const mine = token;
      endTimer = timers.set(() => end(mine), Math.round((safe + PREVIEW_TAIL_SEC) * 1000));
      publish({ key: snapshot.key, phase: 'playing' });
    },
    settle(which) {
      if (which === token && snapshot.phase === 'loading') end(which);
    },
    end,
  };
}

/** The one the app uses: the engine reports into it, the drawer reads it. */
export const previewState: PreviewStateStore = createPreviewState();

/** What the song clock exposes; fields beyond now() are optional so a mock clock still works. */
export interface SongClockLike {
  now(): number;
  cps?: number;
  latency?: number;
  num_cycles_at_cps_change?: number;
  seconds_at_cps_change?: number;
}

export interface PreviewStart {
  /** Cycle of the song the preview starts at, so it lands on the same spot in the bar. */
  fromCycle: number;
  /** Seconds from now until the first note. */
  leadSec: number;
}

const BEATS_PER_CYCLE = 4;
/** Notes need a moment to reach the audio thread. */
export const MIN_PREVIEW_LEAD_SEC = 0.04;

const finite = (value: number | undefined): value is number => typeof value === 'number' && Number.isFinite(value);

/** Audio time of a song cycle: the clock's own formula when it shares it, else an estimate from now. */
function cycleTimer(clock: SongClockLike, cps: number, nowSec: number, nowCycle: number): (cycle: number) => number {
  const latency = finite(clock.latency) ? clock.latency : 0.1;
  if (finite(clock.num_cycles_at_cps_change) && finite(clock.seconds_at_cps_change)) {
    const cycles0 = clock.num_cycles_at_cps_change;
    const seconds0 = clock.seconds_at_cps_change;
    return (cycle) => (cycle - cycles0) / cps + seconds0 + latency;
  }
  return (cycle) => nowSec + (cycle - nowCycle) / cps + Math.max(0, latency - 0.05);
}

/**
 * While the song plays, a preview starts on the song's next beat and plays the same part of the
 * bar, so it is heard in time with the music instead of on top of it at random.
 */
export function alignPreviewToSong(clock: SongClockLike, fallbackCps: number, nowSec: number): PreviewStart {
  const cps = finite(clock.cps) && clock.cps > 0 ? clock.cps : fallbackCps;
  const rawNow = clock.now();
  const nowCycle = finite(rawNow) ? Math.max(0, rawNow) : 0;
  const timeOf = cycleTimer(clock, cps, nowSec, nowCycle);
  const beat = 1 / BEATS_PER_CYCLE;
  let fromCycle = Math.ceil(nowCycle * BEATS_PER_CYCLE + 1e-9) / BEATS_PER_CYCLE;
  for (let guard = 0; guard < BEATS_PER_CYCLE * 2 && timeOf(fromCycle) < nowSec + MIN_PREVIEW_LEAD_SEC; guard += 1) {
    fromCycle += beat;
  }
  const leadSec = Math.max(MIN_PREVIEW_LEAD_SEC, timeOf(fromCycle) - nowSec);
  return { fromCycle, leadSec };
}

export interface TimedEvent {
  /** Audio time the event is for. */
  at: number;
  fire: () => void;
}

/** Notes reach the audio engine this long before they sound; the rest can still be called off. */
export const PREVIEW_LOOKAHEAD_SEC = 0.1;

/**
 * Hands each note to the audio engine shortly before it sounds, so Stop (or the next preview)
 * can cancel the notes still to come. Returns the cancel function.
 */
export function scheduleAhead(
  events: readonly TimedEvent[],
  nowSec: () => number,
  timers: PreviewTimers = browserTimers,
  lookaheadSec = PREVIEW_LOOKAHEAD_SEC,
): () => void {
  const pending = new Set<unknown>();
  let cancelled = false;
  for (const event of events) {
    const delayMs = (event.at - lookaheadSec - nowSec()) * 1000;
    if (delayMs <= 0) {
      event.fire();
      continue;
    }
    const handle = timers.set(() => {
      pending.delete(handle);
      if (!cancelled) event.fire();
    }, delayMs);
    pending.add(handle);
  }
  return () => {
    cancelled = true;
    for (const handle of pending) timers.clear(handle);
    pending.clear();
  };
}
