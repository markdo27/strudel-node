import { useRef, type ReactNode } from 'react';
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
import { useFrameListener, useTransportSnapshot } from './visual-bus';

interface TransportBarProps {
  /** Slot on the right for later actions (preset drawer toggle, export). */
  actions?: ReactNode;
}

/** The run bar under PLAY: full on the downbeat, softer on the other beats. No loop, no glow. */
function PlayRunBar() {
  const barRef = useRef<HTMLSpanElement>(null);
  const lastBeat = useRef(-1);
  useFrameListener((frame) => {
    const bar = barRef.current;
    if (!bar) return;
    const beat = frame.playing ? frame.beatInBar : -1;
    if (beat === lastBeat.current) return;
    lastBeat.current = beat;
    bar.dataset.beat = beat === 0 ? 'down' : beat > 0 ? 'off' : 'idle';
  });
  return <span ref={barRef} className="play-run" data-beat="idle" aria-hidden="true" />;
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
      className={`btn accent play-btn ${stopping ? 'active' : ''} ${starting ? 'starting' : ''} ${paused ? 'paused' : ''}`}
      aria-pressed={stopping}
      title={title}
      onClick={(event) => {
        void togglePlayback();
        releaseFocusAfterPointerClick(event);
      }}
    >
      <span className={`play-glyph ${stopping || starting ? 'is-stop' : 'is-play'}`} aria-hidden="true" />
      <span className="play-label">{label}</span>
      {paused ? <span className="play-paused">{L.paused}</span> : null}
      <PlayRunBar />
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

/** Meter floor in dB: anything quieter reads as empty. */
const METER_FLOOR_DB = -48;
const PEAK_HOLD_MS = 1200;

function levelPercent(peak: number): number {
  if (!(peak > 0)) return 0;
  const db = 20 * Math.log10(peak);
  return Math.max(0, Math.min(100, ((db - METER_FLOOR_DB) / -METER_FLOOR_DB) * 100));
}

interface MeterChannel {
  fill: HTMLSpanElement | null;
  hold: HTMLSpanElement | null;
  held: number;
  heldAt: number;
}

/** Output level, two rows (left and right) with a peak-hold tick. Written straight from audio frames. */
function TopMeter() {
  const rowsRef = useRef<HTMLSpanElement>(null);
  const channels = useRef<MeterChannel[]>([]);

  useFrameListener((frame) => {
    const rows = rowsRef.current;
    if (!rows) return;
    if (channels.current.length === 0) {
      channels.current = Array.from(rows.querySelectorAll<HTMLSpanElement>('.meter-row')).map((row) => ({
        fill: row.querySelector<HTMLSpanElement>('.meter-fill'),
        hold: row.querySelector<HTMLSpanElement>('.meter-hold'),
        held: 0,
        heldAt: 0,
      }));
    }
    const peaks = frame.playing ? [frame.masterLevels.peakL, frame.masterLevels.peakR] : [0, 0];
    const now = performance.now();
    channels.current.forEach((channel, index) => {
      const level = levelPercent(peaks[index] ?? 0);
      if (level >= channel.held || PEAK_HOLD_MS < now - channel.heldAt) {
        channel.held = level;
        channel.heldAt = now;
      }
      if (channel.fill) channel.fill.style.width = `${level.toFixed(1)}%`;
      if (channel.hold) {
        channel.hold.style.left = `${channel.held.toFixed(1)}%`;
        channel.hold.style.opacity = channel.held > 0 ? '1' : '0';
      }
    });
  });

  return (
    <div className="top-meter" role="img" aria-label={L.meter} title={L.meterTitle}>
      <span className="meter-labels" aria-hidden="true">
        <span>{L.meterLeft}</span>
        <span>{L.meterRight}</span>
      </span>
      <span className="meter-rows" ref={rowsRef} aria-hidden="true">
        {[0, 1].map((row) => (
          <span key={row} className="meter-row">
            <span className="meter-fill" />
            <span className="meter-hold" />
          </span>
        ))}
      </span>
    </div>
  );
}

function ZoneSep() {
  return <span className="zone-sep" aria-hidden="true" />;
}

/**
 * Top bar in three zones. Left: identity, screens and the project menu. Centre: play, play mode,
 * where the song is, tempo, key and groove. Right: level, CODE, MIDI, undo and export.
 */
export function TransportBar({ actions }: TransportBarProps) {
  return (
    <header className="transport">
      <div className="zone zone-left">
        <div className="brand" title={L.brand}>
          <span className="brand-dot" aria-hidden="true" />
          <span className="brand-name">{L.brand}</span>
        </div>
        <ViewTabs />
        <ZoneSep />
        <SetMenu />
      </div>
      <div className="zone zone-center">
        <PlayButton />
        <PlayModeToggle />
        <ClockReadout />
        <ZoneSep />
        <BpmControl />
        <KeyControl />
        <SwingControl />
      </div>
      <div className="zone zone-right">
        <TopMeter />
        <ZoneSep />
        <CodeButton />
        <MidiControls />
        <UndoRedo />
        <ZoneSep />
        {actions}
      </div>
    </header>
  );
}

export default TransportBar;
