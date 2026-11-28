import { describe, expect, it } from 'vitest';
import {
  computeDeepPush,
  mergePushRecords,
  planPushRestore,
  type LayoutBox,
  type PushRecord,
} from '../../src/components/graph/deep-push';

const SOUND_W = 290;
const SOUND_H = 150;

function sound(id: string, y: number, height = SOUND_H): LayoutBox {
  return { id, x: 110, y, width: SOUND_W, height };
}

const HAT = sound('hat-main', 240);
const ACID = sound('acid-main', 400);
const PAD = sound('pad-main', 560);
const FX = { id: 'fx-rumble', x: 480, y: 80, width: 260, height: 110 };

function targetY(moves: readonly PushRecord[], id: string): number | undefined {
  return moves.find((m) => m.id === id)?.to.y;
}

describe('computeDeepPush', () => {
  it('pushes the card below by exactly the overlap and cascades down the column', () => {
    const kick = sound('kick-main', 80, 200);
    const moves = computeDeepPush(kick, [kick, HAT, ACID, PAD, FX]);

    expect(targetY(moves, 'hat-main')).toBe(280);
    expect(targetY(moves, 'acid-main')).toBe(430);
    expect(targetY(moves, 'pad-main')).toBe(580);
    expect(moves.find((m) => m.id === 'hat-main')).toEqual({
      id: 'hat-main',
      from: { x: 110, y: 240 },
      to: { x: 110, y: 280 },
    });
    expect(moves.some((m) => m.id === 'fx-rumble' || m.id === 'kick-main')).toBe(false);
  });

  it('clears a tall panel that already covers several cards', () => {
    const kick = sound('kick-main', 80, 420);
    const moves = computeDeepPush(kick, [HAT, ACID, PAD]);
    expect(targetY(moves, 'hat-main')).toBe(500);
    expect(targetY(moves, 'acid-main')).toBe(650);
    expect(targetY(moves, 'pad-main')).toBe(800);
  });

  it('moves nothing when the open panel still fits above the next card', () => {
    const kick = sound('kick-main', 80, 160);
    expect(computeDeepPush(kick, [HAT, ACID, FX])).toEqual([]);
  });

  it('leaves cards above the open card and cards in other columns alone', () => {
    const hat = sound('hat-main', 240, 400);
    const kick = sound('kick-main', 80);
    const nextColumn = { ...FX, y: 300 };
    const moves = computeDeepPush(hat, [kick, hat, ACID, PAD, nextColumn]);
    expect(moves.some((m) => m.id === 'kick-main' || m.id === 'fx-rumble')).toBe(false);
    expect(targetY(moves, 'acid-main')).toBe(640);
    expect(targetY(moves, 'pad-main')).toBe(790);
  });

  it('only pushes cards the panel or a pushed card actually overlaps', () => {
    const kick = sound('kick-main', 80, 200);
    const farBelow = sound('far', 2000);
    const moves = computeDeepPush(kick, [HAT, farBelow]);
    expect(targetY(moves, 'hat-main')).toBe(280);
    expect(moves.some((m) => m.id === 'far')).toBe(false);
  });
});

describe('planPushRestore', () => {
  const records: PushRecord[] = [
    { id: 'hat-main', from: { x: 110, y: 240 }, to: { x: 110, y: 280 } },
    { id: 'acid-main', from: { x: 110, y: 400 }, to: { x: 110, y: 430 } },
  ];

  it('returns each pushed card to where it was', () => {
    const current = new Map([
      ['hat-main', { x: 110, y: 280 }],
      ['acid-main', { x: 110, y: 430 }],
    ]);
    expect(planPushRestore(records, (id) => current.get(id))).toEqual([
      { id: 'hat-main', from: { x: 110, y: 280 }, to: { x: 110, y: 240 } },
      { id: 'acid-main', from: { x: 110, y: 430 }, to: { x: 110, y: 400 } },
    ]);
  });

  it('skips cards the user has moved since, or that are gone', () => {
    const current = new Map([['hat-main', { x: 110, y: 300 }]]);
    expect(planPushRestore(records, (id) => current.get(id))).toEqual([]);
  });
});

describe('mergePushRecords', () => {
  it('keeps the original spot when a card is pushed again from where it was pushed to', () => {
    const first: PushRecord[] = [{ id: 'hat-main', from: { x: 110, y: 240 }, to: { x: 110, y: 280 } }];
    const again: PushRecord[] = [{ id: 'hat-main', from: { x: 110, y: 280 }, to: { x: 110, y: 320 } }];
    expect(mergePushRecords(first, again)).toEqual([
      { id: 'hat-main', from: { x: 110, y: 240 }, to: { x: 110, y: 320 } },
    ]);
    expect(first[0].to.y).toBe(280);
  });

  it('starts from the new spot when the user moved the card in between', () => {
    const first: PushRecord[] = [{ id: 'hat-main', from: { x: 110, y: 240 }, to: { x: 110, y: 280 } }];
    const again: PushRecord[] = [{ id: 'hat-main', from: { x: 110, y: 600 }, to: { x: 110, y: 650 } }];
    expect(mergePushRecords(first, again)).toEqual(again);
  });
});
