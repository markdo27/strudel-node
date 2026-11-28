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

/** Pushes recorded per open Deep panel, keyed by the id of the card whose panel is open. */
export type PanelPushRecords = ReadonlyMap<string, readonly PushRecord[]>;

/** The moves that put cards back, and the records of the panels that stay open. */
export interface PanelCloseResult {
  moves: PushRecord[];
  records: PanelPushRecords;
}

type PositionOf = (id: string) => NodePosition | undefined;

/**
 * A still-open panel pushed this card on from exactly where the closing panel left it, so it
 * holds the card now. Returns the records with that push re-based on the closing push's start.
 */
function handDownOrigin(records: PanelPushRecords, closing: PushRecord, current: NodePosition): PanelPushRecords {
  for (const [panelId, pushes] of records) {
    const holder = pushes.find(
      (p) => p.id === closing.id && samePosition(p.to, current) && samePosition(p.from, closing.to),
    );
    if (!holder) continue;
    const rebased = pushes.map((p) => (p === holder ? { ...p, from: { ...closing.from } } : p));
    return new Map(records).set(panelId, rebased);
  }
  return records;
}

function closePanel(panelId: string, records: PanelPushRecords, positionOf: PositionOf): PanelCloseResult {
  const moves: PushRecord[] = [];
  let remaining: PanelPushRecords = new Map([...records].filter(([id]) => id !== panelId));
  for (const push of records.get(panelId) ?? []) {
    const current = positionOf(push.id);
    if (!current) continue;
    if (samePosition(current, push.to)) {
      moves.push({ id: push.id, from: { ...current }, to: { ...push.from } });
    } else {
      remaining = handDownOrigin(remaining, push, current);
    }
  }
  return { moves, records: remaining };
}

/**
 * Closing a Deep panel puts back each card it pushed. When another open panel pushed the
 * same card further, the card stays put and that panel takes over the closing push's
 * starting spot, so the card still gets home when the last panel closes, whatever the
 * order. A card the user moved (or removed) stays where the user left it.
 */
export function planClosedPanels(
  records: PanelPushRecords,
  open: ReadonlySet<string>,
  positionOf: PositionOf,
): PanelCloseResult {
  const closed = [...records.keys()].filter((id) => !open.has(id));
  let remaining = records;
  const moved = new Map<string, NodePosition>();
  const moves: PushRecord[] = [];
  for (const panelId of closed) {
    const result = closePanel(panelId, remaining, (id) => moved.get(id) ?? positionOf(id));
    for (const move of result.moves) moved.set(move.id, move.to);
    moves.push(...result.moves);
    remaining = result.records;
  }
  return { moves, records: remaining };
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
