import { useCallback } from 'react';
import { useReactFlow, useStoreApi, type Rect, type Viewport } from '@xyflow/react';
import type { StudioFlowEdge, StudioFlowNode } from './flow-types';

/**
 * The automatic framing never zooms out past this: at 0.9 a card's 12px body text shows at about
 * 11px and its 11px labels at about 10px, the smallest the type scale allows. A set that does not
 * fit whole at this size fills the width instead and is framed from its top (master card on the
 * right included when the width allows); the rest is a scroll or a pan away. Pinch or Ctrl+scroll
 * can still zoom out further by hand (down to the canvas minimum).
 */
export const READABLE_FIT_ZOOM = 0.9;
export const FIT_MAX_ZOOM = 1;

export interface FitPadding {
  /** Pixels kept free above the cards (the toolbar sits above the canvas, so only a margin). */
  top: number;
  /** Pixels kept free under the cards. */
  bottom: number;
  /** Pixels kept free left and right of the cards. */
  x: number;
}

export interface ViewSize {
  width: number;
  height: number;
}

/** Room around the cards, scaled to the canvas so a narrow SPLIT pane keeps most of its width. */
export function fitPadding(size: ViewSize): FitPadding {
  return { top: 24, bottom: Math.round(size.height * 0.04), x: Math.round(Math.min(48, size.width * 0.04)) };
}

/** Offset along one axis: centred when the cards fit, else their start edge at the padding. */
function axisOffset(start: number, length: number, zoom: number, padStart: number, room: number): number {
  const scaled = length * zoom;
  const centring = scaled <= room ? (room - scaled) / 2 : 0;
  return padStart + centring - start * zoom;
}

/**
 * Where to put the viewport so every card shows, but never smaller than `minZoom`. When the whole
 * set does not fit at that zoom, the cards fill the width instead (still never below `minZoom`)
 * and an axis that overflows starts at its edge, so the first sounds are on screen and the rest
 * continues below or to the right. Null when there is nothing to frame or no room to frame it in.
 */
export function readableViewport(
  bounds: Rect,
  size: ViewSize,
  padding: FitPadding = fitPadding(size),
  minZoom = READABLE_FIT_ZOOM,
  maxZoom = FIT_MAX_ZOOM,
): Viewport | null {
  const roomX = size.width - padding.x * 2;
  const roomY = size.height - padding.top - padding.bottom;
  if (bounds.width <= 0 || bounds.height <= 0 || roomX <= 0 || roomY <= 0) return null;
  const widthZoom = roomX / bounds.width;
  const wholeZoom = Math.min(widthZoom, roomY / bounds.height);
  const fitZoom = wholeZoom >= minZoom ? wholeZoom : widthZoom;
  const zoom = Math.min(maxZoom, Math.max(minZoom, fitZoom));
  return {
    x: axisOffset(bounds.x, bounds.width, zoom, padding.x, roomX),
    y: axisOffset(bounds.y, bounds.height, zoom, padding.top, roomY),
    zoom,
  };
}

/** No gliding frame changes for people who asked their system for less motion. */
function motionDuration(duration?: number): number | undefined {
  if (!duration) return undefined;
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  return reduced ? undefined : duration;
}

/**
 * Frames the cards at a readable size. Returns false when nothing could be framed yet (no cards,
 * cards not measured, or the canvas has no size), so a caller can try again later.
 */
export function useReadableFit(): (duration?: number) => boolean {
  const { getNodes, getNodesBounds, setViewport } = useReactFlow<StudioFlowNode, StudioFlowEdge>();
  const store = useStoreApi<StudioFlowNode, StudioFlowEdge>();
  return useCallback(
    (duration?: number) => {
      const { domNode, nodeLookup } = store.getState();
      const rect = domNode?.getBoundingClientRect();
      const nodes = getNodes().filter((node) => !node.hidden);
      const measured = nodes.every((node) => nodeLookup.get(node.id)?.measured.width);
      if (!rect || nodes.length === 0 || !measured) return false;
      const viewport = readableViewport(getNodesBounds(nodes), { width: rect.width, height: rect.height });
      if (!viewport) return false;
      const glide = motionDuration(duration);
      void setViewport(viewport, glide ? { duration: glide } : undefined);
      return true;
    },
    [getNodes, getNodesBounds, setViewport, store],
  );
}
