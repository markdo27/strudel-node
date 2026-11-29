import { useRef, type KeyboardEvent, type PointerEvent } from 'react';

export type HandleAxis = 'x' | 'y';

interface ResizeHandleProps {
  /** x: a vertical bar between left and right panes. y: a horizontal bar above a bottom panel. */
  axis: HandleAxis;
  label: string;
  title: string;
  /** The size it controls, as a percent for screen readers. */
  valueNow: number;
  valueMin: number;
  valueMax: number;
  className?: string;
  /** The pointer moved to this client coordinate (clientX for x, clientY for y). */
  onDrag: (clientPos: number) => void;
  onDragEnd?: () => void;
  /** An arrow key: -1 or 1 (left/up is -1), `large` with Shift. */
  onStep: (direction: -1 | 1, large: boolean) => void;
  /** Double-click puts the default size back (and saves it). */
  onReset: () => void;
}

const BACK_KEYS: Readonly<Record<HandleAxis, string>> = { x: 'ArrowLeft', y: 'ArrowUp' };
const FORWARD_KEYS: Readonly<Record<HandleAxis, string>> = { x: 'ArrowRight', y: 'ArrowDown' };

function stepOf(axis: HandleAxis, key: string): -1 | 1 | null {
  if (key === BACK_KEYS[axis]) return -1;
  if (key === FORWARD_KEYS[axis]) return 1;
  return null;
}

/** A draggable divider: pointer drag, arrow keys, double-click to reset. */
export function ResizeHandle(props: ResizeHandleProps) {
  const { axis, label, title, valueNow, valueMin, valueMax, className = '' } = props;
  const dragging = useRef(false);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    dragging.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.focus({ preventScroll: true });
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    props.onDrag(axis === 'x' ? event.clientX : event.clientY);
  };
  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    dragging.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    props.onDragEnd?.();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = stepOf(axis, event.key);
    if (step === null) return;
    event.preventDefault();
    props.onStep(step, event.shiftKey);
  };

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
      aria-valuenow={Math.round(valueNow)}
      aria-valuemin={Math.round(valueMin)}
      aria-valuemax={Math.round(valueMax)}
      title={title}
      className={`resize-handle resize-handle-${axis} ${className}`.trim()}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onKeyUp={(event) => {
        if (stepOf(axis, event.key) !== null) props.onDragEnd?.();
      }}
      onKeyDown={onKeyDown}
      onDoubleClick={() => props.onReset()}
    />
  );
}
