import type { NodePosition } from '../../model/schema';

/** A card's measured box on the canvas, in canvas units. */
export interface LayoutBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One card moved out of the way of an open Deep panel: where it was and where it went. */
export interface PushRecord {
  id: string;
  from: NodePosition;
  to: NodePosition;
}

function overlapsHorizontally(a: LayoutBox, b: LayoutBox): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width;
}

/** Touching edges do not count as overlapping. */
function overlaps(a: LayoutBox, b: LayoutBox): boolean {
  return overlapsHorizontally(a, b) && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** Lowest y at which `box` clears every blocker it would otherwise sit on. */
function clearedY(box: LayoutBox, blockers: readonly LayoutBox[]): number {
  let y = box.y;
  for (;;) {
    const probe = { ...box, y };
    const bottoms = blockers.filter((blocker) => overlaps(blocker, probe)).map((b) => b.y + b.height);
    if (bottoms.length === 0) return y;
    y = Math.max(...bottoms);
  }
}

/**
 * Cards in the open card's column that its Deep panel now covers move down by exactly the
 * overlap. A card that a pushed card lands on moves too, so nothing ends up hidden.
 * Cards above the open card, cards in other columns, and cards that still fit stay put.
 */
export function computeDeepPush(expanded: LayoutBox, boxes: readonly LayoutBox[]): PushRecord[] {
  const column = boxes
    .filter((box) => box.id !== expanded.id && box.y >= expanded.y && overlapsHorizontally(box, expanded))
    .sort((a, b) => a.y - b.y || a.id.localeCompare(b.id));

  const blockers: LayoutBox[] = [expanded];
  const moves: PushRecord[] = [];
  for (const box of column) {
    const y = clearedY(box, blockers);
    if (y === box.y) continue;
    blockers.push({ ...box, y });
    moves.push({ id: box.id, from: { x: box.x, y: box.y }, to: { x: box.x, y } });
  }
  return moves;
}

function samePosition(a: NodePosition, b: NodePosition): boolean {
  return a.x === b.x && a.y === b.y;
}

/**
 * When the Deep panel closes, each pushed card goes back to where it was, unless the user
 * has moved it since (or it was removed). Returns the moves to apply.
 */
export function planPushRestore(
  records: readonly PushRecord[],
  positionOf: (id: string) => NodePosition | undefined,
): PushRecord[] {
  return records.flatMap((record) => {
    const current = positionOf(record.id);
    if (!current || !samePosition(current, record.to)) return [];
    return [{ id: record.id, from: { x: current.x, y: current.y }, to: { x: record.from.x, y: record.from.y } }];
  });
}

/**
 * Adds a later push (the panel grew again) to the earlier ones for the same open card.
 * A card pushed again from where it was pushed to keeps its original spot to return to;
 * a card the user moved in between starts over from the user's spot.
 */
export function mergePushRecords(existing: readonly PushRecord[], added: readonly PushRecord[]): PushRecord[] {
  const byId = new Map(existing.map((record) => [record.id, record]));
  for (const record of added) {
    const earlier = byId.get(record.id);
    const keepOrigin = earlier !== undefined && samePosition(earlier.to, record.from);
    byId.set(record.id, keepOrigin ? { ...record, from: earlier.from } : record);
  }
  return [...byId.values()];
}
