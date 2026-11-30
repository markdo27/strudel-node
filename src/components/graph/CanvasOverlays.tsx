import { useState } from 'react';
import { Panel, useConnection, type ConnectionState } from '@xyflow/react';
import { usePatchStore } from '../../store/usePatchStore';
import { releaseFocusAfterPointerClick } from '../keyboard';
import { SELECTION_LABELS as S, WIRING_LABELS as W } from '../onboarding-labels';
import { CANVAS_LABELS } from '../ui-labels';

/** What kind of cable is being dragged right now, or null when none is. */
export type WiringFrom = 'sound' | 'fx' | 'target' | null;

export function wiringFromConnection(connection: ConnectionState): WiringFrom {
  if (!connection.inProgress) return null;
  if (connection.fromHandle?.type === 'target') return 'target';
  if (connection.fromNode.type === 'sound') return 'sound';
  if (connection.fromNode.type === 'fx') return 'fx';
  return null;
}

export function useWiringFrom(): WiringFrom {
  return useConnection(wiringFromConnection);
}

const WIRING_HINTS: Record<Exclude<WiringFrom, null>, string> = {
  sound: W.dragFromSound,
  fx: W.dragFromFx,
  target: W.dragToInput,
};

/** A "?" in the toolbar: how sound flows here, kept out of the way of the cards. */
export function CanvasHelp() {
  const [open, setOpen] = useState(false);
  return (
    <div className="canvas-help">
      <button
        type="button"
        className={`sound-bar-btn canvas-help-btn ${open ? 'on' : ''}`}
        aria-expanded={open}
        aria-label={W.helpTitle}
        title={W.helpTitle}
        onClick={(event) => {
          setOpen((value) => !value);
          releaseFocusAfterPointerClick(event);
        }}
      >
        {W.help}
      </button>
      {open ? (
        <div className="canvas-help-pop" role="note" aria-label={W.legendRegion}>
          <p>{W.flowHint}</p>
          <p>{W.legendHint}</p>
          <p>{W.selectHint}</p>
        </div>
      ) : null}
    </div>
  );
}

/** An empty canvas points at the drawer, the same way an empty TRACKS screen does. */
export function CanvasEmpty() {
  const empty = usePatchStore((s) => !s.doc.nodes.some((node) => node.kind === 'sound'));
  if (!empty) return null;
  return (
    <Panel position="top-left" className="canvas-empty">
      <p className="tracks-empty">
        <span className="tracks-empty-arrow" aria-hidden="true">
          {CANVAS_LABELS.emptyArrow}
        </span>
        {CANVAS_LABELS.empty}
      </p>
    </Panel>
  );
}

/** Says where the cable being dragged can land. */
export function WiringHint({ from }: { from: WiringFrom }) {
  if (!from) return null;
  return (
    <div className="wiring-hint" role="status">
      {WIRING_HINTS[from]}
    </div>
  );
}

/** Shown once a box drag (or Shift click) picks two or more cards. */
export function SelectionBar() {
  const selectedIds = usePatchStore((s) => s.selectedNodeIds);
  if (selectedIds.length < 2) return null;
  return (
    <div className="selection-bar" role="region" aria-label={S.region}>
      <span className="selection-count">{S.count(selectedIds.length)}</span>
      <button
        type="button"
        className="btn selection-delete"
        title={S.removeTitle}
        onClick={(event) => {
          usePatchStore.getState().removeNodes(selectedIds);
          releaseFocusAfterPointerClick(event);
        }}
      >
        {S.remove}
      </button>
      <button
        type="button"
        className="btn"
        title={S.clearTitle}
        onClick={(event) => {
          usePatchStore.getState().setSelectedNodes([]);
          releaseFocusAfterPointerClick(event);
        }}
      >
        {S.clear}
      </button>
    </div>
  );
}

/** Top-centre stack: the wiring hint while dragging a cable, else the selection bar. */
export function CanvasNotices({ wiringFrom }: { wiringFrom: WiringFrom }) {
  return (
    <Panel position="top-center" className="canvas-notices">
      {wiringFrom ? <WiringHint from={wiringFrom} /> : <SelectionBar />}
    </Panel>
  );
}
