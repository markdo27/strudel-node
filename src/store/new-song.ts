import type { MasterNode, PatchDocument, StageBars, StageNode } from '../model/schema';

/** Words for "New empty song". Plain language only. */
export const NEW_SONG_LABELS = {
  name: 'New song',
  part: 'A',
  toast: 'New empty song: one 8-bar part, same tempo and key. UNDO brings your last set back.',
} as const;

const PART_ID = 'part-a';
const PART_BARS: StageBars = 8;
/** Where the part and master cards sit on the SOUND canvas. */
const CARD_X = 1100;
const PART_Y = 60;
const MASTER_Y = 320;
const MASTER_GAIN = 0.9;

/**
 * A blank song that keeps the feel of the current one: same tempo, key, scale and swing,
 * one 8-bar part named "A", the master, and no sounds yet.
 */
export function buildNewSongDocument(current: PatchDocument): PatchDocument {
  const part: StageNode = {
    id: PART_ID,
    kind: 'stage',
    stageKind: 'main',
    label: NEW_SONG_LABELS.part,
    bars: PART_BARS,
    position: { x: CARD_X, y: PART_Y },
  };
  const master: MasterNode = {
    id: 'master',
    kind: 'master',
    label: 'Master',
    gain: MASTER_GAIN,
    position: { x: CARD_X, y: MASTER_Y },
  };
  return {
    schemaVersion: 1,
    meta: {
      ...current.meta,
      name: NEW_SONG_LABELS.name,
    },
    transport: {
      ...current.transport,
      playMode: 'loop',
      activeStageId: part.id,
    },
    stageOrder: [part.id],
    nodes: [part, master],
    edges: [],
  };
}
