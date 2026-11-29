import { useCallback, useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import {
  clampSplitRatio,
  DEFAULT_SPLIT_RATIO,
  MIN_LEFT_PX,
  MIN_RIGHT_PX,
  ratioFromPointer,
  readSplitRatio,
  saveSplitRatio,
  SPLIT_KEY_STEP,
  SPLIT_KEY_STEP_LARGE,
} from '../../store/split-ratio';
import { useViewStore } from '../../store/view';
import { CanvasStage } from '../CanvasStage';
import { TracksScreen } from '../tracks/TracksScreen';
import { VIEW_LABELS as L } from '../tracks/tracks-labels';
import { ResizeHandle } from './ResizeHandle';

/** Width of the pane row, kept fresh as the window, drawer or code panel change it. */
function useElementWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    setWidth(element.getBoundingClientRect().width);
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) setWidth(entry.contentRect.width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

/** SPLIT: the SOUND canvas on the left, the TRACKS grid on the right, one store behind both. */
export function SplitView() {
  const rowRef = useRef<HTMLDivElement>(null);
  const width = useElementWidth(rowRef);
  const [ratio, setRatio] = useState(readSplitRatio);
  const shown = clampSplitRatio(ratio, width);
  const latest = useRef(shown);
  latest.current = shown;

  const commit = useCallback(() => {
    saveSplitRatio(latest.current);
    useViewStore.getState().requestCanvasFit();
  }, []);

  const onDrag = (clientX: number) => {
    const rect = rowRef.current?.getBoundingClientRect();
    if (!rect) return;
    setRatio(clampSplitRatio(ratioFromPointer(clientX, rect.left, rect.width), rect.width));
  };
  const onStep = (direction: -1 | 1, large: boolean) => {
    const step = large ? SPLIT_KEY_STEP_LARGE : SPLIT_KEY_STEP;
    setRatio(clampSplitRatio(latest.current + direction * step, width));
  };

  const minPercent = width > 0 ? Math.min(50, (MIN_LEFT_PX / width) * 100) : 10;
  const maxPercent = width > 0 ? Math.max(50, 100 - (MIN_RIGHT_PX / width) * 100) : 90;
  const leftStyle: CSSProperties = { flexBasis: `${shown * 100}%` };

  return (
    <div className="split-view" ref={rowRef} role="group" aria-label={L.splitRegion}>
      <div className="split-pane split-pane-sound" style={leftStyle}>
        <CanvasStage />
      </div>
      <ResizeHandle
        axis="x"
        label={L.divider}
        title={L.dividerTitle}
        valueNow={shown * 100}
        valueMin={minPercent}
        valueMax={maxPercent}
        className="split-divider"
        onDrag={onDrag}
        onDragEnd={commit}
        onStep={onStep}
        onReset={() => {
          setRatio(DEFAULT_SPLIT_RATIO);
          saveSplitRatio(DEFAULT_SPLIT_RATIO);
          useViewStore.getState().requestCanvasFit();
        }}
      />
      <div className="split-pane split-pane-tracks">
        <TracksScreen compact />
      </div>
    </div>
  );
}

export default SplitView;
