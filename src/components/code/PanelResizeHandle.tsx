import { useRef } from 'react';
import {
  clampCodeHeight,
  CODE_HEIGHT_KEY_STEP,
  CODE_HEIGHT_KEY_STEP_LARGE,
  DEFAULT_CODE_HEIGHT,
  MIN_CODE_HEIGHT,
  MIN_WORKSPACE_ABOVE,
  useCodePanel,
} from '../../store/code-panel';
import { requestCanvasFitAfterLayout } from '../../store/view';
import { ResizeHandle } from '../layout/ResizeHandle';
import { CODE_LABELS as L } from './code-labels';

/** The studio column the panel docks into: its height caps the panel. */
function columnOf(element: HTMLElement | null): HTMLElement | null {
  return element?.closest<HTMLElement>('.studio-main') ?? null;
}

/** The top edge of the CODE panel: drag it, use Up/Down, or double-click for the default height. */
export function PanelResizeHandle() {
  const height = useCodePanel((s) => s.height);
  const anchorRef = useRef<HTMLSpanElement>(null);
  const available = () => columnOf(anchorRef.current)?.getBoundingClientRect().height ?? Number.NaN;
  const set = (next: number, persist = false) => useCodePanel.getState().setHeight(clampCodeHeight(next, available()), persist);

  const onDrag = (clientY: number) => {
    const rect = columnOf(anchorRef.current)?.getBoundingClientRect();
    if (rect) set(rect.bottom - clientY);
  };
  const total = available();
  const max = Number.isFinite(total) ? Math.max(MIN_CODE_HEIGHT, total - MIN_WORKSPACE_ABOVE) : height;
  return (
    <span ref={anchorRef} className="code-resize-anchor">
      <ResizeHandle
        axis="y"
        label={L.resize}
        title={L.resizeTitle}
        valueNow={height}
        valueMin={MIN_CODE_HEIGHT}
        valueMax={max}
        className="code-resize"
        onDrag={onDrag}
        onDragEnd={() => {
          set(useCodePanel.getState().height, true);
          requestCanvasFitAfterLayout();
        }}
        onStep={(direction, large) => set(height - direction * (large ? CODE_HEIGHT_KEY_STEP_LARGE : CODE_HEIGHT_KEY_STEP))}
        onReset={() => {
          set(DEFAULT_CODE_HEIGHT, true);
          requestCanvasFitAfterLayout();
        }}
      />
    </span>
  );
}
