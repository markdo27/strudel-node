import { useLayoutEffect, useState, type RefObject } from 'react';

/**
 * Picks the longest clip label that fits its clip on one line, so a clip never shows a word cut
 * in half. Text is measured with a canvas in the clip's own font; the clip re-checks when it is
 * resized and once the web fonts have loaded.
 */

let context: CanvasRenderingContext2D | null | undefined;

function measureContext(): CanvasRenderingContext2D | null {
  if (context !== undefined) return context;
  try {
    context = document.createElement('canvas').getContext('2d');
  } catch {
    context = null;
  }
  return context;
}

/** Index of the first candidate whose text fits `width` px, or the last one when none does. */
export function pickFittingLabel(
  candidates: readonly string[],
  width: number,
  measure: (text: string) => number,
): number {
  const last = candidates.length - 1;
  for (let index = 0; index < last; index += 1) {
    if (measure(candidates[index]) <= width) return index;
  }
  return Math.max(0, last);
}

function contentWidth(host: HTMLElement): number {
  const style = getComputedStyle(host);
  return host.clientWidth - parseFloat(style.paddingLeft || '0') - parseFloat(style.paddingRight || '0');
}

function fontOf(host: HTMLElement): string {
  const style = getComputedStyle(host);
  return `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
}

/**
 * Which of `candidates` to show inside `ref`. Without ResizeObserver (tests, old browsers) the
 * first, fullest label is kept.
 */
export function useFittingLabel(ref: RefObject<HTMLElement | null>, candidates: readonly string[]): number {
  const [index, setIndex] = useState(0);
  const key = candidates.join('\u0000');
  useLayoutEffect(() => {
    const host = ref.current;
    if (!host || candidates.length < 2 || typeof ResizeObserver === 'undefined') {
      setIndex(0);
      return undefined;
    }
    let alive = true;
    const update = () => {
      const ctx = measureContext();
      if (!alive || !ctx) return;
      ctx.font = fontOf(host);
      const next = pickFittingLabel(candidates, contentWidth(host), (text) => ctx.measureText(text).width);
      setIndex((current) => (current === next ? current : next));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(host);
    const fonts = document.fonts;
    fonts?.ready.then(update).catch(() => undefined);
    fonts?.addEventListener?.('loadingdone', update);
    return () => {
      alive = false;
      observer.disconnect();
      fonts?.removeEventListener?.('loadingdone', update);
    };
    // `key` stands for the candidate texts; the array itself is rebuilt on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, key]);
  return Math.min(index, Math.max(0, candidates.length - 1));
}
