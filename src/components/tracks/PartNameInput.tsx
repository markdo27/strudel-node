import { useEffect, useRef, type KeyboardEvent } from 'react';
import { usePatchStore } from '../../store/usePatchStore';
import { TRACKS_LABELS as L } from './tracks-labels';

const MAX_NAME_LENGTH = 24;

/** The name a rename should save, or null when nothing should change. */
export function renamedLabel(draft: string, current: string): string | null {
  const name = draft.trim().slice(0, MAX_NAME_LENGTH);
  return name === '' || name === current ? null : name;
}

interface PartNameInputProps {
  stageId: string;
  label: string;
  onDone: () => void;
}

/** Inline rename of a part. Enter or leaving the box saves (one undo step), Esc cancels. */
export function PartNameInput({ stageId, label, onDone }: PartNameInputProps) {
  const ref = useRef<HTMLInputElement>(null);
  const finished = useRef(false);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);

  const finish = (save: boolean) => {
    if (finished.current) return;
    finished.current = true;
    const name = save ? renamedLabel(ref.current?.value ?? '', label) : null;
    if (name) usePatchStore.getState().updateNodeLabel(stageId, name);
    onDone();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') finish(true);
    else if (event.key === 'Escape') finish(false);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <input
      ref={ref}
      className="track-stage-rename"
      defaultValue={label}
      maxLength={MAX_NAME_LENGTH}
      aria-label={L.renameInput(label)}
      title={L.renameTitle}
      onKeyDown={onKeyDown}
      onBlur={() => finish(true)}
    />
  );
}
