/**
 * Some FX settings live on a wide range of real values (a filter that opens from 60 up to
 * 2000). Players only ever see and drag 0-100; the mapping to the real value stays here.
 */
export const KNOB_POSITION_MAX = 100;
const POSITION_STEP = 1;
const VALUE_DECIMALS = 100;

export interface KnobScale {
  /** Real value -> knob position, 0 to KNOB_POSITION_MAX. */
  toPosition: (value: number) => number;
  /** Knob position -> real value, inside the scale's range. */
  fromPosition: (position: number) => number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Even steps by ear: each step of the knob multiplies the value by the same amount, so the
 * low end gets as much travel as the high end. Values keep two decimals (no coarse step),
 * so every step of the knob changes the sound.
 */
export function logKnobScale(min: number, max: number): KnobScale {
  const span = Math.log(max / min);
  return {
    toPosition: (value) => {
      const safe = clamp(value, min, max);
      return clamp((Math.log(safe / min) / span) * KNOB_POSITION_MAX, 0, KNOB_POSITION_MAX);
    },
    fromPosition: (position) => {
      const p = clamp(position, 0, KNOB_POSITION_MAX) / KNOB_POSITION_MAX;
      const value = Math.round(min * Math.exp(span * p) * VALUE_DECIMALS) / VALUE_DECIMALS;
      return clamp(value, min, max);
    },
  };
}

/** The parts of a knob definition the slider needs. */
export interface ScalableKnob {
  min: number;
  max: number;
  step: number;
  scale?: KnobScale;
}

export interface KnobInput {
  min: number;
  max: number;
  step: number;
  /** Where the slider thumb sits for the current value. */
  position: number;
}

export function knobInput(def: ScalableKnob, value: number): KnobInput {
  if (!def.scale) return { min: def.min, max: def.max, step: def.step, position: value };
  return { min: 0, max: KNOB_POSITION_MAX, step: POSITION_STEP, position: Math.round(def.scale.toPosition(value)) };
}

export function knobValueFromInput(def: ScalableKnob, input: number): number {
  return def.scale ? def.scale.fromPosition(input) : input;
}
