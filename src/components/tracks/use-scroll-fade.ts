import { useEffect, type RefObject } from 'react';

/** Room left to scroll before the right edge stops fading; under a pixel counts as the end. */
const END_SLACK_PX = 1;

/**
 * Marks the TRACKS scroller with `data-more-right` while there are parts past its right edge, so a
 * soft fade says "scroll for more". It also exposes the scrollbar width, so the fade sits beside
 * the scrollbar instead of over it.
 */
export function useScrollFade(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const scroller = ref.current;
    const host = scroller?.parentElement;
    if (!scroller || !host || typeof ResizeObserver === 'undefined') return undefined;
    const update = () => {
      const more = scroller.scrollWidth - scroller.clientWidth - scroller.scrollLeft > END_SLACK_PX;
      host.toggleAttribute('data-more-right', more);
      host.style.setProperty('--scrollbar-w', `${scroller.offsetWidth - scroller.clientWidth}px`);
      host.style.setProperty('--scrollbar-h', `${scroller.offsetHeight - scroller.clientHeight}px`);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(scroller);
    const grid = scroller.firstElementChild;
    if (grid) observer.observe(grid);
    scroller.addEventListener('scroll', update, { passive: true });
    return () => {
      observer.disconnect();
      scroller.removeEventListener('scroll', update);
    };
  }, [ref]);
}
