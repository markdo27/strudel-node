import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { ScaleName } from '../model/schema';
import { ROOT_NOTES } from '../model/scales';
import { clampBpm, stepBpm } from '../model/tempo';
import { usePatchStore } from '../store/usePatchStore';
import { releaseFocusAfterPointerClick } from './keyboard';
import { SCALE_LABELS, TEMPO_LABELS, TRANSPORT_LABELS } from './ui-labels';
import { getTransportSnapshot, useFrameListener } from './visual-bus';

export { BPM_MAX, BPM_MIN } from '../model/tempo';
export const SWING_MAX = 0.35;
const SWING_STEP = 0.01;

const SCALE_NAMES = Object.keys(SCALE_LABELS) as ScaleName[];

/** Text box value -> tempo, or null when it is not a usable number. */
export function parseBpm(text: string): number | null {
  // Drop stray spaces ("13 4" -> 134) and read the whole box strictly, so "13 4" never becomes 13.
  const compact = text.replace(/\s+/g, '');
  if (compact === '') return null;
  const value = Number(compact);
  if (!Number.isFinite(value)) return null;
  return Math.round(clampBpm(value));
}

function blurOnEnter(event: KeyboardEvent<HTMLInputElement>): void {
  if (event.key === 'Enter') event.currentTarget.blur();
}

export function BpmControl() {
  const bpm = usePatchStore((s) => s.doc.meta.bpm);
  const [draft, setDraft] = useState(String(bpm));
  useEffect(() => setDraft(String(bpm)), [bpm]);

  const commit = (value: number | null) => {
    if (value === null || value === bpm) {
      setDraft(String(bpm));
      return;
    }
    usePatchStore.getState().updateMeta({ bpm: value });
  };

  return (
    <div className="readout bpm" title={TEMPO_LABELS.title}>
      <button
        type="button"
        className="step-btn"
        aria-label={TEMPO_LABELS.slower}
        onClick={(event) => {
          commit(stepBpm(bpm, -1));
          releaseFocusAfterPointerClick(event);
        }}
      >
        {TEMPO_LABELS.slowerGlyph}
      </button>
      <input
        className="bpm-input"
        aria-label={TEMPO_LABELS.input}
        inputMode="numeric"
        value={draft}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onBlur={() => commit(parseBpm(draft))}
        onKeyDown={blurOnEnter}
      />
      <button
        type="button"
        className="step-btn"
        aria-label={TEMPO_LABELS.faster}
        onClick={(event) => {
          commit(stepBpm(bpm, 1));
          releaseFocusAfterPointerClick(event);
        }}
      >
        {TEMPO_LABELS.fasterGlyph}
      </button>
      <span className="unit">{TEMPO_LABELS.unit}</span>
    </div>
  );
}

export function KeyControl() {
  const rootNote = usePatchStore((s) => s.doc.meta.rootNote);
  const scale = usePatchStore((s) => s.doc.meta.scale);
  return (
    <div className="readout key" title={TEMPO_LABELS.keyTitle}>
      <span className="unit">{TEMPO_LABELS.keyUnit}</span>
      <select
        aria-label={TEMPO_LABELS.rootNote}
        value={rootNote}
        onChange={(event) => {
          usePatchStore.getState().updateMeta({ rootNote: event.currentTarget.value });
        }}
      >
        {ROOT_NOTES.map((note) => (
          <option key={note} value={note}>
            {note}
          </option>
        ))}
      </select>
      <select
        aria-label={TEMPO_LABELS.scale}
        value={scale}
        onChange={(event) => {
          usePatchStore.getState().updateMeta({ scale: event.currentTarget.value as ScaleName });
        }}
      >
        {SCALE_NAMES.map((name) => (
          <option key={name} value={name}>
            {SCALE_LABELS[name]}
          </option>
        ))}
      </select>
    </div>
  );
}

export function SwingControl() {
  const swing = usePatchStore((s) => s.doc.meta.swing);
  const armed = useRef(true);
  const rearm = () => {
    armed.current = true;
  };
  return (
    <label className="readout swing" title={TEMPO_LABELS.swingTitle}>
      <span className="swing-value">{TEMPO_LABELS.swingValue(Math.round(swing * 100))}</span>
      <input
        type="range"
        aria-label={TEMPO_LABELS.swing}
        min={0}
        max={SWING_MAX}
        step={SWING_STEP}
        value={Math.min(SWING_MAX, swing)}
        onChange={(event) => {
          const record = armed.current;
          armed.current = false;
          usePatchStore.getState().updateMeta({ swing: Number(event.currentTarget.value) }, record);
        }}
        onPointerUp={(event) => {
          rearm();
          event.currentTarget.blur();
        }}
        onKeyUp={rearm}
        onBlur={rearm}
      />
    </label>
  );
}

function pad2(value: number): string {
  return String(Math.max(0, Math.floor(value))).padStart(2, '0');
}

/** Where the song is right now, long and short (the short one shows on narrow screens). */
interface ClockText {
  long: string;
  short: string;
}

function idleClock(stage: string): ClockText {
  return { long: TRANSPORT_LABELS.clockIdle(stage), short: TRANSPORT_LABELS.clockIdleShort(stage) };
}

/** Where the set is right now. Updated straight from audio frames, never through React state. */
export function ClockReadout() {
  const longRef = useRef<HTMLSpanElement>(null);
  const shortRef = useRef<HTMLSpanElement>(null);
  const activeStageId = usePatchStore((s) => s.doc.transport.activeStageId);
  const nodes = usePatchStore((s) => s.doc.nodes);
  const lastText = useRef('');

  const labelOf = (stageId: string): string => {
    const stage = nodes.find((n) => n.id === stageId && n.kind === 'stage');
    return stage ? stage.label.toUpperCase() : stageId.toUpperCase();
  };
  const idle = idleClock(labelOf(activeStageId));

  const write = (text: ClockText) => {
    if (!longRef.current || !shortRef.current || text.long === lastText.current) return;
    lastText.current = text.long;
    longRef.current.textContent = text.long;
    shortRef.current.textContent = text.short;
  };

  useFrameListener((frame) => {
    if (!frame.playing) {
      write(idle);
      return;
    }
    const stage = labelOf(frame.currentStageId);
    const bar = pad2(frame.barInStage + 1);
    const bars = pad2(frame.stageBars);
    write({
      long: TRANSPORT_LABELS.clockPlaying(stage, bar, bars),
      short: TRANSPORT_LABELS.clockPlayingShort(stage, bar, bars),
    });
  });

  useEffect(() => {
    if (getTransportSnapshot().playing || !longRef.current || !shortRef.current) return;
    if (longRef.current.textContent === idle.long) return;
    lastText.current = idle.long;
    longRef.current.textContent = idle.long;
    shortRef.current.textContent = idle.short;
  }, [idle.long, idle.short]);

  return (
    <div className="readout clock" aria-live="off">
      <span ref={longRef} className="clock-long">
        {idle.long}
      </span>
      <span ref={shortRef} className="clock-short">
        {idle.short}
      </span>
    </div>
  );
}
