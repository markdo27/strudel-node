// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The Drive/Chop gate while playing: one gate per beat, scheduled a little ahead of the
 * AudioContext clock. Off when no Drive/Chop card chops.
 */

import type { PatchDocument } from '../model/schema';
import { clampBpm, hasActiveDriveChop } from './engine-helpers';
import type { FxAudioGraph } from './fx-graph';

const MIN_LOOKAHEAD_SEC = 0.25;
const LOOKAHEAD_BEATS = 0.75;
/** A schedule this far behind the clock starts again from now. */
const LATE_SEC = 0.02;
const MAX_GATES_PER_STEP = 16;

export interface ChopScheduler {
  /** Tops the schedule up to the lookahead horizon. */
  schedule(fxGraph: FxAudioGraph | null, doc: PatchDocument, nowSec: number): void;
  /** Starts again from now (after a topology, tempo or chop mode change). */
  restart(fxGraph: FxAudioGraph | null, doc: PatchDocument, nowSec: number): void;
  reset(): void;
}

export function createChopScheduler(): ChopScheduler {
  let scheduledUntilSec = 0;

  const schedule = (fxGraph: FxAudioGraph | null, doc: PatchDocument, nowSec: number): void => {
    if (!fxGraph || !hasActiveDriveChop(doc)) {
      scheduledUntilSec = 0;
      return;
    }

    const safeBpm = clampBpm(doc.meta.bpm);
    const beatSec = 60 / safeBpm;
    const lookaheadHorizon = nowSec + Math.max(MIN_LOOKAHEAD_SEC, beatSec * LOOKAHEAD_BEATS);

    if (scheduledUntilSec < nowSec - LATE_SEC) {
      scheduledUntilSec = nowSec;
    }

    for (let guard = MAX_GATES_PER_STEP; scheduledUntilSec < lookaheadHorizon && guard > 0; guard -= 1) {
      fxGraph.scheduleChopGate(scheduledUntilSec, beatSec, safeBpm);
      scheduledUntilSec += beatSec;
    }
  };

  return {
    schedule,
    restart(fxGraph, doc, nowSec) {
      scheduledUntilSec = 0;
      schedule(fxGraph, doc, nowSec);
    },
    reset() {
      scheduledUntilSec = 0;
    },
  };
}
