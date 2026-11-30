import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import type { ScaleName } from '../model/schema';
import { stageSpans } from '../model/arrangement';
import { ROOT_NOTES } from '../model/scales';
import { clampBpm, stepBpm } from '../model/tempo';
import { usePatchStore } from '../store/usePatchStore';
import { useAnchoredPopover } from './anchored-popover';
import { partDisplayName } from './display-names';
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

/** The swing range itself. The first move of a drag records one undo step; the rest ride along. */
function SwingRange() {
  const swing = usePatchStore((s) => s.doc.meta.swing);
  const armed = useRef(true);
  const rearm = () => {
    armed.current = true;
  };
  return (
    <input
      type="range"
      className="swing-range"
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
      onPointerUp={rearm}
      onKeyUp={rearm}
      onBlur={rearm}
    />
  );
}

/** Swing as a compact SW n% button; the slider opens in a small panel under it. */
export function SwingControl() {
  const swing = usePatchStore((s) => s.doc.meta.swing);
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const style = useAnchoredPopover(open, buttonRef, panelRef);
  const percent = Math.round(swing * 100);

  const close = (returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) buttonRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return undefined;
    panelRef.current?.querySelector<HTMLInputElement>('input')?.focus();
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (panelRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [open]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={`btn swing-btn ${open ? 'active' : ''}`}
        title={TEMPO_LABELS.swingTitle}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={TEMPO_LABELS.swingValue(percent)}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="swing-value">{TEMPO_LABELS.swingShort(percent)}</span>
      </button>
      {open
        ? createPortal(
            <div
              ref={panelRef}
              className="swing-pop"
              role="dialog"
              aria-label={TEMPO_LABELS.swingPanel}
              style={style}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.stopPropagation();
                  close(true);
                }
              }}
            >
              <div className="swing-pop-head">
                <span>{TEMPO_LABELS.swingPanel}</span>
                <span className="swing-pop-value">{TEMPO_LABELS.swingValue(percent)}</span>
              </div>
              <SwingRange />
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

function pad(value: number, width: number): string {
  return String(Math.max(0, Math.floor(value))).padStart(width, '0');
}

interface ClockText {
  position: string;
  stage: string;
}

/**
 * Where the set is right now, as a two-line LCD: song position (bar.beat.step) on top,
 * then the part and its bar. Updated straight from audio frames, never through React state.
 */
export function ClockReadout() {
  const posRef = useRef<HTMLSpanElement>(null);
  const longRef = useRef<HTMLSpanElement>(null);
  const doc = usePatchStore((s) => s.doc);
  const activeStageId = doc.transport.activeStageId;
  const spans = useMemo(() => stageSpans(doc).spans, [doc]);
  const lastText = useRef('');

  const spanOf = (stageId: string) => spans.find((span) => span.id === stageId);
  const labelOf = (stageId: string): string => {
    const stage = doc.nodes.find((n) => n.id === stageId && n.kind === 'stage');
    return partDisplayName(stage ? stage.label : stageId.toUpperCase());
  };

  const activeSpan = spanOf(activeStageId);
  const idle: ClockText = {
    position: activeSpan
      ? TRANSPORT_LABELS.clockPosition(pad(activeSpan.startBar + 1, 3), 1, 1)
      : TRANSPORT_LABELS.clockIdlePosition,
    stage: TRANSPORT_LABELS.clockIdle(labelOf(activeStageId), activeSpan?.bars ?? 0),
  };

  const write = (text: ClockText) => {
    const key = `${text.position}|${text.stage}`;
    if (!posRef.current || !longRef.current || key === lastText.current) return;
    lastText.current = key;
    posRef.current.textContent = text.position;
    longRef.current.textContent = text.stage;
  };

  useFrameListener((frame) => {
    if (!frame.playing) {
      write(idle);
      return;
    }
    const startBar = spanOf(frame.currentStageId)?.startBar ?? 0;
    write({
      position: TRANSPORT_LABELS.clockPosition(
        pad(startBar + frame.barInStage + 1, 3),
        frame.beatInBar + 1,
        (frame.step16 % 4) + 1,
      ),
      stage: TRANSPORT_LABELS.clockPlaying(
        labelOf(frame.currentStageId),
        pad(frame.barInStage + 1, 2),
        pad(frame.stageBars, 2),
      ),
    });
  });

  useEffect(() => {
    if (getTransportSnapshot().playing) return;
    write(idle);
    // write() dedupes, so this only touches the DOM when the idle text really changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idle.position, idle.stage]);

  return (
    <div className="readout clock lcd" aria-live="off" title={TRANSPORT_LABELS.clockTitle}>
      <span ref={posRef} className="clock-pos">
        {idle.position}
      </span>
      <span ref={longRef} className="clock-long">
        {idle.stage}
      </span>
    </div>
  );
}
