import { memo, useRef, type RefObject } from 'react';
import { releaseFocusAfterPointerClick } from '../keyboard';
import { DEEP_PANEL_LABELS, SOUND_CARD_LABELS } from '../ui-labels';
import { useFrameListener } from '../visual-bus';
import type { ChoiceDef, ControlDef, KnobDef, ToggleDef } from './knob-defs';
import { knobInput, knobValueFromInput } from './knob-scale';
import type { StepCell } from './step-logic';

/** live: feeds the stage in focus. neutral: revealed by hover. dim: everything else. */
export type NodeTone = 'live' | 'neutral' | 'dim';

/** Classes React Flow reads to keep controls from dragging or panning the canvas. */
export const NO_DRAG = 'nodrag nopan';

const STEP_COUNT = 16;

export type ParamChange = (key: string, value: unknown, recordHistory: boolean) => void;

export function cardClassName(base: string, tone: NodeTone, extra: Record<string, boolean>): string {
  const flags = Object.entries(extra)
    .filter(([, on]) => on)
    .map(([name]) => name);
  return [base, tone, ...flags].join(' ');
}

export function readNumber(params: object, key: string, fallback = 0): number {
  const value = (params as Record<string, unknown>)[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/**
 * One history entry per gesture: the first change of a drag records undo history,
 * the rest of the drag updates in place.
 */
function useGestureHistory(): { take: () => boolean; rearm: () => void } {
  const armed = useRef(true);
  return {
    take: () => {
      const record = armed.current;
      armed.current = false;
      return record;
    },
    rearm: () => {
      armed.current = true;
    },
  };
}

interface KnobProps {
  def: KnobDef;
  value: number;
  onChange: (value: number, recordHistory: boolean) => void;
}

export const Knob = memo(function Knob({ def, value, onChange }: KnobProps) {
  const history = useGestureHistory();
  const input = knobInput(def, value);
  const span = input.max - input.min;
  const fill = span > 0 ? Math.max(0, Math.min(1, (input.position - input.min) / span)) : 0;
  const shown = def.format ? def.format(value) : String(value);
  return (
    <label className="knob">
      <span className="knob-lbl">
        <span>{def.label}</span>
        <span>{shown}</span>
      </span>
      <span className="slider">
        <span className="slider-fill" style={{ width: `${fill * 100}%` }} />
      </span>
      <input
        className={`knob-input ${NO_DRAG}`}
        type="range"
        aria-label={def.label}
        min={input.min}
        max={input.max}
        step={input.step}
        value={input.position}
        onChange={(event) => onChange(knobValueFromInput(def, Number(event.currentTarget.value)), history.take())}
        onPointerUp={(event) => {
          history.rearm();
          // Hand the keyboard back to the studio so Space plays again after a drag.
          event.currentTarget.blur();
        }}
        onKeyUp={history.rearm}
        onBlur={history.rearm}
      />
    </label>
  );
});

interface ChoiceProps {
  def: ChoiceDef;
  value: unknown;
  onChange: (patch: Record<string, unknown>) => void;
}

export const ChoiceChip = memo(function ChoiceChip({ def, value, onChange }: ChoiceProps) {
  const index = def.options.findIndex((option) => option.value === value);
  return (
    <label className="deep-chip choice-chip">
      <span>{def.label}</span>
      <select
        className={NO_DRAG}
        aria-label={def.label}
        value={index < 0 ? '' : String(index)}
        onChange={(event) => {
          const option = def.options[Number(event.currentTarget.value)];
          if (option) onChange({ ...(def.resetPatch ?? {}), [def.key]: option.value });
          event.currentTarget.blur();
        }}
      >
        {index < 0 ? <option value="">-</option> : null}
        {def.options.map((option, i) => (
          <option key={String(option.value)} value={String(i)}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
});

interface ToggleProps {
  def: ToggleDef;
  value: boolean;
  onChange: (value: boolean) => void;
}

export const ToggleChip = memo(function ToggleChip({ def, value, onChange }: ToggleProps) {
  return (
    <button
      type="button"
      className={`deep-chip toggle-chip ${value ? 'on' : ''} ${NO_DRAG}`}
      aria-pressed={value}
      onClick={(event) => {
        onChange(!value);
        releaseFocusAfterPointerClick(event);
      }}
    >
      <span>{def.label}</span>
      <strong>{value ? DEEP_PANEL_LABELS.on : DEEP_PANEL_LABELS.off}</strong>
    </button>
  );
});

interface ControlProps {
  def: ControlDef;
  params: object;
  onParam: ParamChange;
  onPatch: (patch: Record<string, unknown>) => void;
}

/** Renders any control descriptor against a params object. */
export function ControlView({ def, params, onParam, onPatch }: ControlProps) {
  const raw = (params as Record<string, unknown>)[def.key];
  if (def.kind === 'knob') {
    return (
      <Knob
        def={def}
        value={readNumber(params, def.key, def.min)}
        onChange={(value, record) => onParam(def.key, value, record)}
      />
    );
  }
  if (def.kind === 'toggle') {
    return <ToggleChip def={def} value={raw === true} onChange={(value) => onParam(def.key, value, true)} />;
  }
  return <ChoiceChip def={def} value={raw} onChange={onPatch} />;
}

interface StepStripProps {
  cells: readonly StepCell[];
  label: string;
  onToggle: (index: number) => void;
  stripRef?: RefObject<HTMLDivElement | null>;
  className?: string;
}

export const StepStrip = memo(function StepStrip({ cells, label, onToggle, stripRef, className }: StepStripProps) {
  return (
    <div className={`steps-16 ${className ?? ''} ${NO_DRAG}`} ref={stripRef} role="group" aria-label={label}>
      {cells.slice(0, STEP_COUNT).map((cell, index) => (
        <button
          key={index}
          type="button"
          className={`st ${cell.state}`}
          aria-label={SOUND_CARD_LABELS.step(label, index + 1)}
          aria-pressed={cell.state !== 'off'}
          onClick={(event) => {
            onToggle(index);
            releaseFocusAfterPointerClick(event);
          }}
        >
          {cell.text}
        </button>
      ))}
    </div>
  );
});

/**
 * Drives the LED glow (CSS var --pulse) and the step playhead straight from audio frames.
 * Touches the DOM only when a value changes, never React state.
 */
export function useVoicePulse(
  nodeId: string,
  rootRef: RefObject<HTMLDivElement | null>,
  stripRef?: RefObject<HTMLDivElement | null>,
): void {
  const lastPulse = useRef(-1);
  const lastStep = useRef(-1);
  useFrameListener((frame) => {
    const root = rootRef.current;
    if (root) {
      const pulse = frame.playing ? Math.round((frame.activeVoicePulses[nodeId] ?? 0) * 100) / 100 : 0;
      if (pulse !== lastPulse.current) {
        lastPulse.current = pulse;
        root.style.setProperty('--pulse', String(pulse));
      }
    }
    const strip = stripRef?.current;
    if (!strip) return;
    const step = frame.playing ? ((Math.floor(frame.step16) % STEP_COUNT) + STEP_COUNT) % STEP_COUNT : -1;
    if (step === lastStep.current) return;
    strip.children[lastStep.current]?.classList.remove('playhead');
    if (step >= 0) strip.children[step]?.classList.add('playhead');
    lastStep.current = step;
  });
}
