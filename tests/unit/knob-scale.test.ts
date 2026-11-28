import { describe, expect, it } from 'vitest';
import { FX_CONTROLS, type KnobDef } from '../../src/components/nodes/knob-defs';
import {
  KNOB_POSITION_MAX,
  knobInput,
  knobValueFromInput,
  logKnobScale,
} from '../../src/components/nodes/knob-scale';

const RISER_START = logKnobScale(60, 2000);
const POSITIONS = Array.from({ length: KNOB_POSITION_MAX + 1 }, (_, i) => i);

function fxKnob(fx: keyof typeof FX_CONTROLS, key: string): KnobDef {
  const found = FX_CONTROLS[fx].knobs.find((k) => k.key === key);
  if (!found) throw new Error(`missing knob ${fx}.${key}`);
  return found;
}

describe('logKnobScale', () => {
  it('maps the ends of the range to 0 and 100 and back', () => {
    expect(RISER_START.toPosition(60)).toBe(0);
    expect(RISER_START.toPosition(2000)).toBe(100);
    expect(RISER_START.fromPosition(0)).toBe(60);
    expect(RISER_START.fromPosition(100)).toBe(2000);
  });

  it('puts the middle of the knob at the musical middle of the range', () => {
    expect(RISER_START.fromPosition(50)).toBeCloseTo(Math.sqrt(60 * 2000), 1);
  });

  it('clamps values and positions outside the range', () => {
    expect(RISER_START.toPosition(10)).toBe(0);
    expect(RISER_START.toPosition(99999)).toBe(100);
    expect(RISER_START.fromPosition(-5)).toBe(60);
    expect(RISER_START.fromPosition(150)).toBe(2000);
  });

  it('moves the sound on every single step and reads back the same position', () => {
    for (const p of POSITIONS) {
      expect(Math.round(RISER_START.toPosition(RISER_START.fromPosition(p)))).toBe(p);
      if (p > 0) expect(RISER_START.fromPosition(p)).toBeGreaterThan(RISER_START.fromPosition(p - 1));
    }
  });
});

describe('knob input', () => {
  it('drives a scaled knob with a 0-100 slider and keeps the real value internal', () => {
    const start = fxKnob('filterRiser', 'startHz');
    expect(knobInput(start, 60)).toEqual({ min: 0, max: 100, step: 1, position: 0 });
    expect(knobInput(start, 2000).position).toBe(100);
    expect(knobInput(start, 180).position).toBe(31);
    expect(knobValueFromInput(start, 0)).toBe(60);
    expect(knobValueFromInput(start, 100)).toBe(2000);
  });

  it('leaves a plain knob on its own range', () => {
    const tone = fxKnob('filter', 'tone');
    expect(knobInput(tone, 0.4)).toEqual({ min: 0, max: 1, step: 0.01, position: 0.4 });
    expect(knobValueFromInput(tone, 0.4)).toBe(0.4);
  });
});

describe('FX knob labels and numbers', () => {
  it('names the riser knobs Start, Open To and Whoosh', () => {
    expect(FX_CONTROLS.filterRiser.knobs.map((k) => k.label)).toEqual(['Start', 'Open To', 'Whoosh']);
    expect(fxKnob('hallSpace', 'lowCutHz').label).toBe('Clean Lows');
    expect(fxKnob('rumble', 'subLevel').label).toBe('Sub');
  });

  it('shows every FX knob as a whole number from 0 to 100', () => {
    for (const card of Object.values(FX_CONTROLS)) {
      for (const k of card.knobs) {
        const shown = [k.min, (k.min + k.max) / 2, k.max].map((v) => (k.format ? k.format(v) : String(v)));
        expect(shown[0]).toBe('0');
        expect(shown[2]).toBe('100');
        expect(shown[1]).toMatch(/^\d{1,3}$/);
      }
    }
  });

  it('keeps the riser and hall knobs on their real ranges under the hood', () => {
    expect(knobValueFromInput(fxKnob('filterRiser', 'endHz'), 100)).toBe(16000);
    expect(knobValueFromInput(fxKnob('filterRiser', 'endHz'), 0)).toBe(1000);
    expect(knobValueFromInput(fxKnob('hallSpace', 'lowCutHz'), 0)).toBe(40);
    expect(knobValueFromInput(fxKnob('hallSpace', 'lowCutHz'), 100)).toBe(800);
  });
});
