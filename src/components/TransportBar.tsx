import type { ReactNode } from 'react';
import { usePatchStore } from '../store/usePatchStore';
import { togglePlayback } from './playback';
import { BpmControl, ClockReadout, KeyControl, RigPicker, SwingControl } from './transport-controls';
import { useTransportSnapshot } from './visual-bus';

interface TransportBarProps {
  /** Slot on the right for later actions (preset drawer toggle, export). */
  actions?: ReactNode;
}

function PlayButton() {
  const { playing, starting } = useTransportSnapshot();
  const label = starting ? 'LOADING' : playing ? 'STOP' : 'PLAY';
  return (
    <button
      type="button"
      className={`btn play-btn ${playing ? 'active' : 'accent'}`}
      aria-pressed={playing}
      title={playing ? 'Stop (Space)' : 'Play (Space)'}
      onClick={(event) => {
        void togglePlayback();
        event.currentTarget.blur();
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
    <div className="segmented" role="group" aria-label="Play mode">
      <button
        type="button"
        className={`btn ${playMode === 'loop' ? 'active' : ''}`}
        aria-pressed={playMode === 'loop'}
        title="Keep looping the stage you picked"
        onClick={(event) => {
          choose('loop');
          event.currentTarget.blur();
        }}
      >
        LOOP STAGE
      </button>
      <button
        type="button"
        className={`btn ${playMode === 'flow' ? 'active' : ''}`}
        aria-pressed={playMode === 'flow'}
        title="Play the stages one after another like a full track"
        onClick={(event) => {
          choose('flow');
          event.currentTarget.blur();
        }}
      >
        FLOW SONG
      </button>
    </div>
  );
}

function UndoRedo() {
  const canUndo = usePatchStore((s) => s.past.length > 0);
  const canRedo = usePatchStore((s) => s.future.length > 0);
  return (
    <div className="segmented" role="group" aria-label="History">
      <button
        type="button"
        className="btn"
        disabled={!canUndo}
        title="Undo (Ctrl+Z)"
        onClick={(event) => {
          usePatchStore.getState().undo();
          event.currentTarget.blur();
        }}
      >
        UNDO
      </button>
      <button
        type="button"
        className="btn"
        disabled={!canRedo}
        title="Redo (Ctrl+Shift+Z)"
        onClick={(event) => {
          usePatchStore.getState().redo();
          event.currentTarget.blur();
        }}
      >
        REDO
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
        STRUDEL NODE
      </div>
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
        <RigPicker />
        <UndoRedo />
        {actions}
      </div>
    </header>
  );
}

export default TransportBar;
