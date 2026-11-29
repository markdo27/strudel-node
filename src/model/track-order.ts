import type { PatchDocument } from './schema';

/** Saved row order is separate from node order: changing it never reassigns a voice or orbit. */
export function orderTrackRows<T extends { id: string }>(rows: readonly T[], order?: readonly string[]): T[] {
  if (!order) return [...rows];
  const byId = new Map(rows.map((row) => [row.id, row]));
  const sorted: T[] = [];
  for (const id of order) {
    const row = byId.get(id);
    if (!row) continue;
    sorted.push(row);
    byId.delete(id);
  }
  // New sounds and newly independent FX appear after the rows that were explicitly arranged.
  for (const row of rows) if (byId.has(row.id)) sorted.push(row);
  return sorted;
}

/** One move, placing the source at the target's old index in the visible rows. */
export function moveTrackOrder(order: readonly string[], sourceId: string, targetId: string): string[] | null {
  const from = order.indexOf(sourceId);
  const to = order.indexOf(targetId);
  if (from < 0 || to < 0 || from === to) return null;
  const next = [...order];
  next.splice(from, 1);
  next.splice(to, 0, sourceId);
  return next;
}

/** Removed cards cannot leave dangling IDs in a saved project. */
export function cleanTrackOrder(doc: PatchDocument): PatchDocument {
  if (!doc.trackOrder) return doc;
  const existing = new Set(doc.nodes.filter((node) => node.kind === 'sound' || node.kind === 'fx').map((node) => node.id));
  const order = doc.trackOrder.filter((id) => existing.has(id));
  return order.length === doc.trackOrder.length ? doc : { ...doc, trackOrder: order };
}
