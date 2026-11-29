import { useLayoutEffect, useState, type CSSProperties, type RefObject } from 'react';

/** Room between the button and the popover, and from the popover to the window edge. */
const GAP_PX = 6;
const EDGE_PX = 8;
const UNPLACED: CSSProperties = { position: 'fixed', top: 0, left: 0, opacity: 0, pointerEvents: 'none' };

export interface AnchorRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/**
 * Where a popover sits under its button, right edges aligned, kept inside the window.
 * Fixed coordinates, so a scrolling or clipping parent (the top bar) can never hide it.
 */
export function anchoredPosition(
  anchor: AnchorRect,
  popoverWidth: number,
  viewportWidth: number,
): { top: number; left: number } {
  const maxLeft = Math.max(EDGE_PX, viewportWidth - popoverWidth - EDGE_PX);
  const left = Math.min(maxLeft, Math.max(EDGE_PX, anchor.right - popoverWidth));
  return { top: Math.round(anchor.bottom + GAP_PX), left: Math.round(left) };
}

/**
 * Keeps an open popover pinned under its button while the window resizes or anything scrolls.
 * Returns the fixed-position style; see-through until the first measure so it never flashes at 0,0.
 * Opacity, not visibility: the menu focuses its first item in the same commit, and a
 * visibility-hidden element cannot take focus.
 */
export function useAnchoredPopover(
  open: boolean,
  anchorRef: RefObject<HTMLElement | null>,
  popoverRef: RefObject<HTMLElement | null>,
): CSSProperties {
  const [style, setStyle] = useState<CSSProperties>(UNPLACED);
  useLayoutEffect(() => {
    if (!open) return undefined;
    const place = () => {
      const anchor = anchorRef.current;
      const popover = popoverRef.current;
      if (!anchor || !popover) return;
      const { top, left } = anchoredPosition(anchor.getBoundingClientRect(), popover.offsetWidth, window.innerWidth);
      setStyle({ position: 'fixed', top, left });
    };
    place();
    window.addEventListener('resize', place);
    // Capture: a scroll inside the top bar (narrow windows) moves the button too.
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, anchorRef, popoverRef]);
  return style;
}
