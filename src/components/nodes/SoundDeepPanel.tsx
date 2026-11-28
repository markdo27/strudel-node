import { memo } from 'react';
import type { SoundNode } from '../../model/schema';
import { DEEP_PANEL_LABELS } from '../ui-labels';
import { DEEP_CONTROLS } from './knob-defs';
import { ControlView, NO_DRAG, StepStrip, type ParamChange } from './node-parts';
import { cycleNoteDegree, noteRowCells, toggleNoteStepFlag, type NoteRowKind } from './step-logic';

interface SoundDeepPanelProps {
  node: SoundNode;
  onParam: ParamChange;
  onPatch: (patch: Record<string, unknown>) => void;
}

const NOTE_ROW_LABELS: Record<NoteRowKind, string> = {
  note: DEEP_PANEL_LABELS.note,
  accent: DEEP_PANEL_LABELS.accent,
  slide: DEEP_PANEL_LABELS.slide,
};

function NoteRows({ node, onPatch }: { node: SoundNode; onPatch: (patch: Record<string, unknown>) => void }) {
  if (node.soundType !== 'acid303' && node.soundType !== 'subBass') return null;
  const rows: NoteRowKind[] = node.soundType === 'acid303' ? ['note', 'accent', 'slide'] : ['note'];
  const steps = node.params.steps;

  const toggle = (row: NoteRowKind, index: number): void => {
    if (row === 'note') {
      onPatch({ steps: cycleNoteDegree(steps, index) });
      return;
    }
    if (node.soundType === 'acid303') {
      onPatch({ steps: toggleNoteStepFlag(node.params.steps, index, row) });
    }
  };

  return (
    <div className="note-rows">
      {rows.map((row) => (
        <div className="note-row" key={row}>
          <span className="note-row-label">{NOTE_ROW_LABELS[row]}</span>
          <StepStrip
            className={`note-strip note-strip-${row}`}
            label={NOTE_ROW_LABELS[row]}
            cells={noteRowCells(steps, row)}
            onToggle={(index) => toggle(row, index)}
          />
        </div>
      ))}
    </div>
  );
}

/** The Deep layer: every musical control for a sound, still with no code or DSP words. */
function SoundDeepPanelView({ node, onParam, onPatch }: SoundDeepPanelProps) {
  return (
    <div className={`deep-panel nowheel ${NO_DRAG}`}>
      <div className="deep-head">{DEEP_PANEL_LABELS.head}</div>
      <div className="deep-grid">
        {DEEP_CONTROLS[node.soundType].map((def) => (
          <ControlView key={def.key} def={def} params={node.params} onParam={onParam} onPatch={onPatch} />
        ))}
      </div>
      <NoteRows node={node} onPatch={onPatch} />
    </div>
  );
}

export const SoundDeepPanel = memo(SoundDeepPanelView);
