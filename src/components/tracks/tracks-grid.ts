import type { StageSpan } from '../../model/arrangement';

/**
 * Sizes for the TRACKS grid. The pixel values live in tracks.css (--name-col, --part-min,
 * --row-h) so the full screen and the SPLIT pane can differ without a second code path.
 */

/** The sound names, then one column per part, as wide as its share of the song's bars. */
export function gridColumns(spans: readonly StageSpan[]): string {
  return ['var(--name-col)', ...spans.map((span) => `minmax(var(--part-min), ${span.bars}fr)`)].join(' ');
}

/**
 * Header, one row per sound, the "+ Add sound" row, then a filler that runs the part columns to
 * the bottom of the screen. An empty song has no filler, so its hint sits right under the grid.
 */
export function gridRows(rowCount: number): string {
  const rows = ['auto', ...Array.from({ length: rowCount + 1 }, () => 'minmax(var(--row-h), auto)')];
  return (rowCount > 0 ? [...rows, '1fr'] : rows).join(' ');
}

const BEATS_PER_BAR = 4;
const SECONDS_PER_MINUTE = 60;

/** "3:00": how long the song runs at its tempo, four beats to the bar. */
export function songClock(totalBars: number, bpm: number): string {
  const seconds = bpm > 0 ? Math.round((totalBars * BEATS_PER_BAR * SECONDS_PER_MINUTE) / bpm) : 0;
  return `${Math.floor(seconds / SECONDS_PER_MINUTE)}:${String(seconds % SECONDS_PER_MINUTE).padStart(2, '0')}`;
}

export interface RulerMark {
  /** Bar number in the whole song, counting from 1. */
  bar: number;
  /** Where the bar starts, as a share of the part's width (0 to 1). */
  at: number;
  /** The first bar of the part; always shown, the others hide when the column is narrow. */
  first: boolean;
}

/** Numbered bars under a part header: its first bar, then every 4 bars (every 8 in long parts). */
export function rulerMarks(startBar: number, bars: number): RulerMark[] {
  if (bars <= 0) return [];
  const step = bars >= 32 ? 8 : 4;
  const marks: RulerMark[] = [];
  for (let offset = 0; offset < bars; offset += step) {
    marks.push({ bar: startBar + offset + 1, at: offset / bars, first: offset === 0 });
  }
  return marks;
}
