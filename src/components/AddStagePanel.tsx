import { useState, type FormEvent } from 'react';
import type { StageBars } from '../model/schema';
import { usePatchStore } from '../store/usePatchStore';
import { STAGE_BAR_OPTIONS } from './nodes/stage-logic';
import { ADD_PART_LABELS as L } from './tracks/tracks-labels';

const DEFAULT_STAGE_NAME: string = L.defaultName;
const DEFAULT_STAGE_BARS: StageBars = 16;
const MAX_STAGE_NAME_LENGTH = 24;

/** Adds a new part of the set (a custom stage) at the end of the song. */
export function AddStagePanel() {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(DEFAULT_STAGE_NAME);
  const [bars, setBars] = useState<StageBars>(DEFAULT_STAGE_BARS);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim().slice(0, MAX_STAGE_NAME_LENGTH);
    if (!trimmed) {
      usePatchStore.getState().showToast('warn', L.needsName);
      return;
    }
    usePatchStore.getState().addStage(trimmed.toUpperCase(), 'custom', bars);
    setOpen(false);
    setName(DEFAULT_STAGE_NAME);
  };

  if (!open) {
    return (
      <button type="button" className="btn add-stage-open" onClick={() => setOpen(true)} title={L.openTitle}>
        {L.open}
      </button>
    );
  }

  return (
    <form className="add-stage" onSubmit={submit}>
      <input
        className="field add-stage-name"
        aria-label={L.name}
        value={name}
        maxLength={MAX_STAGE_NAME_LENGTH}
        autoFocus
        onChange={(event) => setName(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') setOpen(false);
        }}
      />
      <select
        className="field"
        aria-label={L.bars}
        value={bars}
        onChange={(event) => setBars(Number(event.currentTarget.value) as StageBars)}
      >
        {STAGE_BAR_OPTIONS.map((option) => (
          <option key={option} value={option}>
            {L.barsOption(option)}
          </option>
        ))}
      </select>
      <button type="submit" className="btn accent">
        {L.add}
      </button>
      <button type="button" className="btn" onClick={() => setOpen(false)}>
        {L.cancel}
      </button>
    </form>
  );
}

export default AddStagePanel;
