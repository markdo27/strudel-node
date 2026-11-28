import { describe, it, expect } from 'vitest';
import type { SoundNode } from '../../src/model/schema';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';
import {
  cycleNoteDegree,
  drumStepState,
  mainStepCells,
  nextDegree,
  nextDrumStepValue,
  noteRowCells,
  toggleDrumStep,
  toggleMainStep,
  toggleNoteStepFlag,
} from '../../src/components/nodes/step-logic';
import {
  ENERGY_SEGMENTS,
  energySegments,
  stageNumberLabel,
  stageRolePills,
} from '../../src/components/nodes/stage-logic';

function berlinSound(id: string): SoundNode {
  const doc = STARTER_RIGS.find((r) => r.id === 'berlin-warehouse')?.build();
  const node = doc?.nodes.find((n) => n.id === id);
  if (!node || node.kind !== 'sound') throw new Error(`sound ${id} missing`);
  return node;
}

describe('drum step clicks', () => {
  it('kick toggles between off and hit', () => {
    expect(nextDrumStepValue('kick', 0)).toBe(1);
    expect(nextDrumStepValue('kick', 1)).toBe(0);
    expect(nextDrumStepValue('kick', 0.5)).toBe(0);
  });

  it('hi-hat cycles off -> closed -> open -> off', () => {
    expect(nextDrumStepValue('hihat', 0)).toBe(1);
    expect(nextDrumStepValue('hihat', 1)).toBe(2);
    expect(nextDrumStepValue('hihat', 2)).toBe(0);
  });

  it('snare cycles off -> full -> ghost -> off', () => {
    expect(nextDrumStepValue('snare', 0)).toBe(2);
    expect(nextDrumStepValue('snare', 2)).toBe(1);
    expect(nextDrumStepValue('snare', 1)).toBe(0);
  });

  it('treats a broken value as off', () => {
    expect(nextDrumStepValue('kick', Number.NaN)).toBe(1);
  });

  it('returns a new step list and leaves the old one alone', () => {
    const steps = [1, 0, 0, 0];
    const next = toggleDrumStep('kick', steps, 1);
    expect(next).toEqual([1, 1, 0, 0]);
    expect(steps).toEqual([1, 0, 0, 0]);
    expect(next).not.toBe(steps);
  });

  it('maps hit strengths to cell states', () => {
    expect(drumStepState('kick', 0)).toBe('off');
    expect(drumStepState('kick', 1)).toBe('on');
    expect(drumStepState('hihat', 2)).toBe('strong');
    expect(drumStepState('snare', 2)).toBe('on');
    expect(drumStepState('snare', 1)).toBe('soft');
    expect(drumStepState('snare', Number.NaN)).toBe('off');
  });
});

describe('note steps', () => {
  it('cycles the scale step 1-8 and wraps', () => {
    expect(nextDegree(0)).toBe(1);
    expect(nextDegree(7)).toBe(0);
    expect(nextDegree(-1)).toBe(0);
    expect(nextDegree(Number.NaN)).toBe(1);
  });

  it('updates one step immutably', () => {
    const steps = [
      { active: true, degree: 0, accent: false },
      { active: false, degree: 3, accent: false },
    ];
    const flagged = toggleNoteStepFlag(steps, 1, 'accent');
    expect(flagged[1].accent).toBe(true);
    expect(steps[1].accent).toBe(false);
    expect(flagged[0]).toBe(steps[0]);
    const cycled = cycleNoteDegree(steps, 1);
    expect(cycled[1].degree).toBe(4);
    expect(steps[1].degree).toBe(3);
  });

  it('builds Deep note rows with readable step numbers', () => {
    const steps = [
      { active: true, degree: 0, accent: true, slide: false },
      { active: false, degree: 4, accent: false, slide: true },
    ];
    expect(noteRowCells(steps, 'note')).toEqual([
      { state: 'on', text: '1' },
      { state: 'off', text: '5' },
    ]);
    expect(noteRowCells(steps, 'accent').map((c) => c.state)).toEqual(['strong', 'off']);
    expect(noteRowCells(steps, 'slide').map((c) => c.state)).toEqual(['off', 'on']);
  });
});

describe('compact step strip', () => {
  it('shows 16 cells for drums and the acid line, none for the pad', () => {
    expect(mainStepCells(berlinSound('kick-main'))).toHaveLength(16);
    expect(mainStepCells(berlinSound('acid-main'))).toHaveLength(16);
    expect(mainStepCells(berlinSound('pad-main'))).toBeNull();
    expect(toggleMainStep(berlinSound('pad-main'), 0)).toBeNull();
  });

  it('a click on the strip returns a params patch, not a mutated node', () => {
    const kick = berlinSound('kick-main');
    if (kick.soundType !== 'kick') throw new Error('expected kick');
    const before = [...kick.params.steps];
    const patch = toggleMainStep(kick, 1) as { steps: number[] };
    expect(patch.steps[1]).toBe(before[1] > 0 ? 0 : 1);
    expect(kick.params.steps).toEqual(before);
  });
});

describe('stage card helpers', () => {
  it('lists playing roles (recommended first) and at most two missing hints', () => {
    const pills = stageRolePills('main', new Set(['bass', 'pulse']));
    expect(pills.present).toEqual(['pulse', 'bass']);
    expect(pills.missing).toEqual(['top', 'perc']);
    expect(stageRolePills('intro', undefined)).toEqual({ present: [], missing: ['pulse', 'top'] });
    expect(stageRolePills('intro', new Set(['pulse', 'bass'])).present).toEqual(['pulse', 'bass']);
  });

  it('clamps energy to the five segments', () => {
    expect(energySegments(undefined)).toBe(0);
    expect(energySegments(Number.NaN)).toBe(0);
    expect(energySegments(-2)).toBe(0);
    expect(energySegments(2.6)).toBe(3);
    expect(energySegments(9)).toBe(ENERGY_SEGMENTS);
  });

  it('numbers stages with two digits', () => {
    expect(stageNumberLabel(3)).toBe('03');
    expect(stageNumberLabel(0)).toBe('01');
    expect(stageNumberLabel(12)).toBe('12');
  });
});
