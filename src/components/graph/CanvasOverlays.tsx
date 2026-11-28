import { Panel, useConnection, type ConnectionState } from '@xyflow/react';
import { usePatchStore } from '../../store/usePatchStore';
import { releaseFocusAfterPointerClick } from '../keyboard';
import { SELECTION_LABELS as S, WIRING_LABELS as W } from '../onboarding-labels';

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

/** The sound to FX to stage to master path, always in view so the next wire is obvious. */
export function LaneLegend() {
  const lastLane = W.lanes.length - 1;
  return (
    <Panel position="top-left" className="lane-legend" aria-label={W.legendRegion}>
      <div className="lane-legend-row">
        {W.lanes.map((lane, index) => (
          <span key={lane} className="lane-legend-step">
            <span className={`lane-chip lane-${index}`}>{lane}</span>
            {index < lastLane ? <span className="lane-arrow">{W.arrow}</span> : null}
          </span>
        ))}
      </div>
      <p className="lane-legend-hint">{W.legendHint}</p>
      <p className="lane-legend-hint">{W.selectHint}</p>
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
