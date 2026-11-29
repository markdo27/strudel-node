import type { ReactNode } from 'react';
import { usePatchStore } from '../store/usePatchStore';
import { audioPausedWhilePlaying, useAudioContextState } from './audio-paused';
import { CodeButton } from './code/CodeButton';
import { MidiControls } from './midi/MidiControls';
import { releaseFocusAfterPointerClick } from './keyboard';
import { togglePlayback } from './playback';
import { SetMenu } from './SetMenu';
import { BpmControl, ClockReadout, KeyControl, SwingControl } from './transport-controls';
import { ViewTabs } from './tracks/ViewTabs';
import { TRANSPORT_LABELS as L } from './ui-labels';
import { useTransportSnapshot } from './visual-bus';

interface TransportBarProps {
  /** Slot on the right for later actions (preset drawer toggle, export). */
  actions?: ReactNode;
}

function PlayButton() {
  const { playing, starting } = useTransportSnapshot();
  const paused = audioPausedWhilePlaying(playing, useAudioContextState());
  const stopping = playing && !paused;
  const label = starting ? L.loading : stopping ? L.stop : L.play;
  const title = paused ? L.pausedTitle : stopping ? L.stopTitle : L.playTitle;
  return (
    <button
      type="button"
      className={`btn play-btn ${stopping ? 'active' : 'accent'} ${paused ? 'paused' : ''}`}
      aria-pressed={stopping}
      title={title}
      onClick={(event) => {
        void togglePlayback();
        releaseFocusAfterPointerClick(event);
      }}
    >
      <span className="play-glyph" aria-hidden="true">
        {stopping || starting ? '■' : '▶'}
      </span>
      {label}
      {paused ? <span className="play-paused">{L.paused}</span> : null}
    </button>
  );
}

/** One switch: LOOP repeats the picked part, SONG plays the parts in order. */
function PlayModeToggle() {
  const playMode = usePatchStore((s) => s.doc.transport.playMode);
  // The engine picks the new mode up from the document sync in App.
  const choose = (mode: 'loop' | 'flow') => usePatchStore.getState().setPlayMode(mode);
  const option = (mode: 'loop' | 'flow', text: string, title: string) => (
    <button
      type="button"
      className={`mode-option ${playMode === mode ? 'on' : ''}`}
      aria-pressed={playMode === mode}
      title={title}
      onClick={(event) => {
        choose(mode);
        releaseFocusAfterPointerClick(event);
      }}
    >
      {text}
    </button>
  );
  return (
    <div className="mode-switch" role="group" aria-label={L.playModeGroup}>
      {option('loop', L.loop, L.loopTitle)}
      {option('flow', L.song, L.songTitle)}
    </div>
  );
}

function UndoIcon({ flip = false }: { flip?: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width="14"
      height="14"
      aria-hidden="true"
      focusable="false"
      style={flip ? { transform: 'scaleX(-1)' } : undefined}
    >
      <path
        d="M6 3 2.5 6.5 6 10M3 6.5h6.5a4 4 0 0 1 0 8H7"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function UndoRedo() {
  const canUndo = usePatchStore((s) => s.past.length > 0);
  const canRedo = usePatchStore((s) => s.future.length > 0);
  return (
    <div className="segmented" role="group" aria-label={L.historyGroup}>
      <button
        type="button"
        className="btn icon-btn"
        disabled={!canUndo}
        aria-label={L.undo}
        title={L.undoTitle}
        onClick={(event) => {
          usePatchStore.getState().undo();
          releaseFocusAfterPointerClick(event);
        }}
      >
        <UndoIcon />
      </button>
      <button
        type="button"
        className="btn icon-btn"
        disabled={!canRedo}
        aria-label={L.redo}
        title={L.redoTitle}
        onClick={(event) => {
          usePatchStore.getState().redo();
          releaseFocusAfterPointerClick(event);
        }}
      >
        <UndoIcon flip />
      </button>
    </div>
  );
}

/** Top bar: screens, play, tempo, key, groove, where the song is, CODE, the SET menu, undo and export. */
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
        <CodeButton />
        <MidiControls />
        <SetMenu />
        <UndoRedo />
        {actions}
      </div>
    </header>
  );
}

export default TransportBar;
