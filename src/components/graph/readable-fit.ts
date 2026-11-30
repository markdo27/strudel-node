import { useCallback } from 'react';
import { useReactFlow, useStoreApi, type Rect, type Viewport } from '@xyflow/react';
import type { StudioFlowEdge, StudioFlowNode } from './flow-types';

/**
 * The automatic framing never zooms out past this. Every starter set (master card included) fits
 * a 1280x800 window above it, so opening SOUND shows the whole rack with no wire running off
 * screen. A bigger set (or a narrow SPLIT pane) is framed from its top-left corner and the rest is
 * a pan or a scroll away. Pinch or Ctrl+scroll can still zoom out further by hand (down to the
 * canvas minimum).
 */
export const READABLE_FIT_ZOOM = 0.45;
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
 * Where to put the viewport so every card shows, but never smaller than `minZoom`. When the set
 * does not fit at that zoom, its top-left corner is framed instead of its middle, so the first
 * sounds are on screen and the rest continues to the right and below. Null when there is nothing
 * to frame or no room to frame it in.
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
  const fitZoom = Math.min(roomX / bounds.width, roomY / bounds.height);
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
