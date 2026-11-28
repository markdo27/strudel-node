import { describe, expect, it } from 'vitest';
import type { NodePosition } from '../../src/model/schema';
import {
  computeDeepPush,
  mergePushRecords,
  planClosedPanels,
  type LayoutBox,
  type PanelPushRecords,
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

type Positions = ReadonlyMap<string, NodePosition>;

/** Closes every panel not in `open`, applies the moves, and returns where the cards end up. */
function closePanels(records: PanelPushRecords, open: readonly string[], positions: Positions) {
  const result = planClosedPanels(records, new Set(open), (id) => positions.get(id));
  const moved = new Map(positions);
  for (const move of result.moves) moved.set(move.id, move.to);
  return { ...result, positions: moved as Positions };
}

const at = (y: number): NodePosition => ({ x: 110, y });
const push = (id: string, fromY: number, toY: number): PushRecord => ({ id, from: at(fromY), to: at(toY) });

describe('planClosedPanels', () => {
  it('returns each card a closed panel pushed to where it was', () => {
    const records: PanelPushRecords = new Map([['kick-main', [push('hat-main', 240, 280), push('acid-main', 400, 430)]]]);
    const positions = new Map([['hat-main', at(280)], ['acid-main', at(430)]]);
    const result = closePanels(records, [], positions);
    expect(result.moves).toEqual([
      { id: 'hat-main', from: at(280), to: at(240) },
      { id: 'acid-main', from: at(430), to: at(400) },
    ]);
    expect(result.records.size).toBe(0);
  });

  it('keeps the records of panels that are still open', () => {
    const records: PanelPushRecords = new Map([['kick-main', [push('hat-main', 240, 280)]]]);
    const result = closePanels(records, ['kick-main'], new Map([['hat-main', at(280)]]));
    expect(result.moves).toEqual([]);
    expect(result.records).toEqual(records);
  });

  it('leaves cards the user has moved since, and cards that are gone', () => {
    const records: PanelPushRecords = new Map([['kick-main', [push('hat-main', 240, 280), push('acid-main', 400, 430)]]]);
    const result = closePanels(records, [], new Map([['hat-main', at(300)]]));
    expect(result.moves).toEqual([]);
    expect(result.records.size).toBe(0);
  });

  describe('two Deep panels stacked in one column (kick pushes acid 400 to 430, hat pushes it on to 470)', () => {
    const stacked = (): PanelPushRecords =>
      new Map([
        ['kick-main', [push('acid-main', 400, 430)]],
        ['hat-main', [push('acid-main', 430, 470)]],
      ]);
    const pushedFurther = new Map([['acid-main', at(470)]]);

    it('closing the kick first leaves acid in place for the hat, then the hat sends it home', () => {
      const kickClosed = closePanels(stacked(), ['hat-main'], pushedFurther);
      expect(kickClosed.positions.get('acid-main')).toEqual(at(470));
      expect(kickClosed.records).toEqual(new Map([['hat-main', [push('acid-main', 400, 470)]]]));

      const allClosed = closePanels(kickClosed.records, [], kickClosed.positions);
      expect(allClosed.positions.get('acid-main')).toEqual(at(400));
    });

    it('closing the hat first steps acid back to 430, then the kick sends it home', () => {
      const hatClosed = closePanels(stacked(), ['kick-main'], pushedFurther);
      expect(hatClosed.positions.get('acid-main')).toEqual(at(430));

      const allClosed = closePanels(hatClosed.records, [], hatClosed.positions);
      expect(allClosed.positions.get('acid-main')).toEqual(at(400));
    });

    it('closing both at once sends acid home', () => {
      expect(closePanels(stacked(), [], pushedFurther).positions.get('acid-main')).toEqual(at(400));
    });

    it('does not change the records it was given', () => {
      const records = stacked();
      closePanels(records, ['hat-main'], pushedFurther);
      expect(records).toEqual(stacked());
    });

    it('a card the user dragged between the two pushes returns to the user spot, not the old origin', () => {
      // Kick pushed acid 400 -> 430, the user dragged it to 600, then the hat pushed it 600 -> 640.
      const records: PanelPushRecords = new Map([
        ['kick-main', [push('acid-main', 400, 430)]],
        ['hat-main', [push('acid-main', 600, 640)]],
      ]);
      const kickClosed = closePanels(records, ['hat-main'], new Map([['acid-main', at(640)]]));
      expect(kickClosed.positions.get('acid-main')).toEqual(at(640));
      expect(kickClosed.records).toEqual(new Map([['hat-main', [push('acid-main', 600, 640)]]]));
      expect(closePanels(kickClosed.records, [], kickClosed.positions).positions.get('acid-main')).toEqual(at(600));
    });

    it('a card the user dragged after both pushes stays where the user put it', () => {
      const dragged = new Map([['acid-main', at(700)]]);
      const kickClosed = closePanels(stacked(), ['hat-main'], dragged);
      const allClosed = closePanels(kickClosed.records, [], kickClosed.positions);
      expect(allClosed.positions.get('acid-main')).toEqual(at(700));
    });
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
