import { describe, expect, it } from 'vitest';
import { FIT_MAX_ZOOM, READABLE_FIT_ZOOM, readableViewport, type FitPadding } from '../../src/components/graph/readable-fit';

const PADDING: FitPadding = { top: 50, bottom: 10, x: 20 };
const VIEW = { width: 1000, height: 700 };

describe('readable canvas framing', () => {
  it('centres a small set and never zooms in past 1', () => {
    const viewport = readableViewport({ x: 0, y: 0, width: 400, height: 200 }, VIEW, PADDING);
    expect(viewport?.zoom).toBe(FIT_MAX_ZOOM);
    // room 960 x 640: centred on both axes inside the padding
    expect(viewport?.x).toBe(20 + (960 - 400) / 2);
    expect(viewport?.y).toBe(50 + (640 - 200) / 2);
  });

  it('zooms out to fit a set that fits above the readable size', () => {
    const viewport = readableViewport({ x: 100, y: 100, width: 1050, height: 600 }, VIEW, PADDING);
    expect(viewport?.zoom).toBeCloseTo(960 / 1050);
    expect(viewport?.zoom).toBeGreaterThanOrEqual(READABLE_FIT_ZOOM);
  });

  it('stops at the readable size and frames a big set from its top-left corner', () => {
    const bounds = { x: 200, y: 80, width: 3000, height: 2400 };
    const viewport = readableViewport(bounds, VIEW, PADDING);
    expect(viewport?.zoom).toBe(READABLE_FIT_ZOOM);
    // the first card's corner lands at the padding, not off screen
    expect(viewport!.x + bounds.x * viewport!.zoom).toBeCloseTo(PADDING.x);
    expect(viewport!.y + bounds.y * viewport!.zoom).toBeCloseTo(PADDING.top);
  });

  it('centres the axis that fits while the other starts at its edge', () => {
    const bounds = { x: 0, y: 0, width: 500, height: 2000 };
    const viewport = readableViewport(bounds, VIEW, PADDING);
    expect(viewport?.zoom).toBe(READABLE_FIT_ZOOM);
    expect(viewport?.x).toBeCloseTo(20 + (960 - 500 * READABLE_FIT_ZOOM) / 2);
    expect(viewport?.y).toBe(PADDING.top);
  });

  it('gives up when there is nothing to frame or no room', () => {
    expect(readableViewport({ x: 0, y: 0, width: 0, height: 100 }, VIEW, PADDING)).toBeNull();
    expect(readableViewport({ x: 0, y: 0, width: 100, height: 100 }, { width: 30, height: 700 }, PADDING)).toBeNull();
  });
});
