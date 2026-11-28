import type { SoundNode, SoundNodeType } from '../../model/schema';

export type DrumSoundType = Extract<SoundNodeType, 'kick' | 'hihat' | 'snare'>;

/** Number of scale degrees a note step cycles through (one octave of a seven-note scale plus the octave). */
export const NOTE_DEGREE_COUNT = 8;

/**
 * What one click on a drum step does.
 * - kick: off <-> hit
 * - hi-hat: off -> closed -> open -> off
 * - snare/clap: off -> full hit -> ghost hit -> off
 */
export function nextDrumStepValue(soundType: DrumSoundType, current: number): number {
  const value = Number.isFinite(current) ? current : 0;
  switch (soundType) {
    case 'kick':
      return value > 0 ? 0 : 1;
    case 'hihat':
      if (value <= 0) return 1;
      return value >= 2 ? 0 : 2;
    case 'snare':
      if (value <= 0) return 2;
      return value >= 2 ? 1 : 0;
  }
}

export function toggleDrumStep(
  soundType: DrumSoundType,
  steps: readonly number[],
  index: number,
): number[] {
  return steps.map((value, i) => (i === index ? nextDrumStepValue(soundType, value) : value));
}

export function toggleNoteStepFlag<T extends { active: boolean; accent?: boolean; slide?: boolean }>(
  steps: readonly T[],
  index: number,
  flag: 'active' | 'accent' | 'slide',
): T[] {
  return steps.map((step, i) => (i === index ? { ...step, [flag]: !step[flag] } : step));
}

export function nextDegree(current: number): number {
  const value = Number.isFinite(current) ? Math.round(current) : 0;
  const wrapped = ((value % NOTE_DEGREE_COUNT) + NOTE_DEGREE_COUNT) % NOTE_DEGREE_COUNT;
  return (wrapped + 1) % NOTE_DEGREE_COUNT;
}

export function cycleNoteDegree<T extends { degree: number }>(steps: readonly T[], index: number): T[] {
  return steps.map((step, i) => (i === index ? { ...step, degree: nextDegree(step.degree) } : step));
}

/** CSS state name for a drum step, used for the three drum hit strengths. */
export function drumStepState(soundType: DrumSoundType, value: number): 'off' | 'on' | 'strong' | 'soft' {
  if (!(value > 0)) return 'off';
  if (soundType === 'snare') return value >= 2 ? 'on' : 'soft';
  return value >= 2 ? 'strong' : 'on';
}

export type StepCellState = 'off' | 'on' | 'strong' | 'soft';

export interface StepCell {
  state: StepCellState;
  /** Small text inside the cell, used for note numbers in Deep rows. */
  text?: string;
}

/** The 16-step strip shown on a compact Sound card, or null for sounds without steps (pads). */
export function mainStepCells(node: SoundNode): StepCell[] | null {
  switch (node.soundType) {
    case 'kick':
    case 'hihat':
    case 'snare': {
      const soundType = node.soundType;
      return node.params.steps.map((value) => ({ state: drumStepState(soundType, value) }));
    }
    case 'acid303':
      return node.params.steps.map((step) => ({
        state: step.active ? (step.accent ? 'strong' : 'on') : 'off',
      }));
    case 'subBass':
      return node.params.steps.map((step) => ({ state: step.active ? 'on' : 'off' }));
    case 'darkPad':
      return null;
  }
}

/** Params patch for one click on the compact strip, or null when the sound has no steps. */
export function toggleMainStep(node: SoundNode, index: number): Record<string, unknown> | null {
  switch (node.soundType) {
    case 'kick':
    case 'hihat':
    case 'snare':
      return { steps: toggleDrumStep(node.soundType, node.params.steps, index) };
    case 'acid303':
      return { steps: toggleNoteStepFlag(node.params.steps, index, 'active') };
    case 'subBass':
      return { steps: toggleNoteStepFlag(node.params.steps, index, 'active') };
    case 'darkPad':
      return null;
  }
}

export type NoteRowKind = 'note' | 'accent' | 'slide';

interface NoteStepShape {
  active: boolean;
  degree: number;
  accent?: boolean;
  slide?: boolean;
}

/** Cells for a Deep note row. Note cells show the scale step (1-8) of each step. */
export function noteRowCells(steps: readonly NoteStepShape[], row: NoteRowKind): StepCell[] {
  return steps.map((step) => {
    if (row === 'note') return { state: step.active ? 'on' : 'off', text: String(step.degree + 1) };
    if (row === 'accent') return { state: step.accent ? 'strong' : 'off' };
    return { state: step.slide ? 'on' : 'off' };
  });
}
