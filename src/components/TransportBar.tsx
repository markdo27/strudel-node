import type { ReactNode } from 'react';
import { usePatchStore } from '../store/usePatchStore';
import { releaseFocusAfterPointerClick } from './keyboard';
import { togglePlayback } from './playback';
import { BpmControl, ClockReadout, KeyControl, RigPicker, SwingControl } from './transport-controls';
import { PROJECT_LABELS as P } from './onboarding-labels';
import { useTourStore } from './tour/tour-model';
import { ViewTabs } from './tracks/ViewTabs';
import { TRANSPORT_LABELS as L } from './ui-labels';
import { useTransportSnapshot } from './visual-bus';

interface TransportBarProps {
  /** Slot on the right for later actions (preset drawer toggle, export). */
  actions?: ReactNode;
}

function PlayButton() {
  const { playing, starting } = useTransportSnapshot();
  const label = starting ? L.loading : playing ? L.stop : L.play;
  return (
    <button
      type="button"
      className={`btn play-btn ${playing ? 'active' : 'accent'}`}
      aria-pressed={playing}
      title={playing ? L.stopTitle : L.playTitle}
      onClick={(event) => {
        void togglePlayback();
        releaseFocusAfterPointerClick(event);
      }}
    >
      <span className="play-glyph" aria-hidden="true">
        {playing || starting ? '■' : '▶'}
      </span>
      {label}
    </button>
  );
}

function PlayModeToggle() {
  const playMode = usePatchStore((s) => s.doc.transport.playMode);
  // The engine picks the new mode up from the document sync in App.
  const choose = (mode: 'loop' | 'flow') => usePatchStore.getState().setPlayMode(mode);
  return (
    <div className="segmented" role="group" aria-label={L.playModeGroup}>
      <button
        type="button"
        className={`btn ${playMode === 'loop' ? 'active' : ''}`}
        aria-pressed={playMode === 'loop'}
        title={L.loopStageTitle}
        onClick={(event) => {
          choose('loop');
          releaseFocusAfterPointerClick(event);
        }}
      >
        {L.loopStage}
      </button>
      <button
        type="button"
        className={`btn ${playMode === 'flow' ? 'active' : ''}`}
        aria-pressed={playMode === 'flow'}
        title={L.flowSongTitle}
        onClick={(event) => {
          choose('flow');
          releaseFocusAfterPointerClick(event);
        }}
      >
        {L.flowSong}
      </button>
    </div>
  );
}

/** NEW starts a blank project (undo brings the old one back); GUIDE replays the tour. */
function ProjectButtons() {
  return (
    <>
      <button
        type="button"
        className="btn new-canvas-btn"
        title={P.newCanvasTitle}
        onClick={(event) => {
          usePatchStore.getState().newProject();
          releaseFocusAfterPointerClick(event);
        }}
      >
        {P.newCanvas}
      </button>
      <button
        type="button"
        className="btn guide-btn"
        title={P.guideTitle}
        onClick={(event) => {
          useTourStore.getState().start();
          releaseFocusAfterPointerClick(event);
        }}
      >
        {P.guide}
      </button>
    </>
  );
}

function UndoRedo() {
  const canUndo = usePatchStore((s) => s.past.length > 0);
  const canRedo = usePatchStore((s) => s.future.length > 0);
  return (
    <div className="segmented" role="group" aria-label={L.historyGroup}>
      <button
        type="button"
        className="btn"
        disabled={!canUndo}
        title={L.undoTitle}
        onClick={(event) => {
          usePatchStore.getState().undo();
          releaseFocusAfterPointerClick(event);
        }}
      >
        {L.undo}
      </button>
      <button
        type="button"
        className="btn"
        disabled={!canRedo}
        title={L.redoTitle}
        onClick={(event) => {
          usePatchStore.getState().redo();
          releaseFocusAfterPointerClick(event);
        }}
      >
        {L.redo}
      </button>
    </div>
  );
}

/** Top bar: play, tempo, key, groove, where the set is, and starter sets. No code anywhere. */
export function TransportBar({ actions }: TransportBarProps) {
  return (
    <header className="transport">
      <div className="brand">
        <span className="brand-dot" aria-hidden="true" />
        {L.brand}
      </div>
      <ViewTabs />
      <div className="transport-group">
        <PlayButton />
        <PlayModeToggle />
      </div>
      <div className="transport-group">
        <BpmControl />
        <KeyControl />
        <SwingControl />
      </div>
      <ClockReadout />
      <div className="transport-spacer" />
      <div className="transport-group">
        <ProjectButtons />
        <RigPicker />
        <UndoRedo />
        {actions}
      </div>
    </header>
  );
}

export default TransportBar;
