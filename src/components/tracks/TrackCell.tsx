import { memo, useCallback, useEffect, useRef, useState } from 'react';
import type { TrackRow, TrackVersion } from '../../model/arrangement';
import { usePatchStore } from '../../store/usePatchStore';
import { TRACKS_LABELS as L } from './tracks-labels';

export interface TrackCellProps {
  row: TrackRow;
  stageId: string;
  stageLabel: string;
  /** Versions of this row that play in the stage now. */
  tapIds: readonly string[];
  /** The version a click on an empty cell turns on. */
  preferredTapId: string;
  focused: boolean;
}

export function versionLabel(version: TrackVersion): string {
  return version.clean ? L.clean : version.fxLabels.join(L.versionArrow);
}

function useCloseOnOutside(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) close();
    };
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [open, close]);
  return ref;
}

/** Arrow keys walk the open version menu, wrapping at the ends. */
function moveMenuFocus(menu: HTMLElement | null, step: 1 | -1): void {
  if (!menu) return;
  const items = [...menu.querySelectorAll<HTMLElement>('[role^="menuitem"]')];
  if (items.length === 0) return;
  const index = items.indexOf(document.activeElement as HTMLElement);
  items[(index + step + items.length) % items.length].focus();
}

/** Names of the FX versions playing in a cell; empty when only the clean sound plays. */
export function fxChipText(playing: readonly TrackVersion[]): string {
  const fxVersions = playing.filter((version) => !version.clean);
  return fxVersions.map(versionLabel).join(' + ');
}

/** One grid cell: is this sound in this part, and which version of it (clean or through FX). */
function TrackCellView({ row, stageId, stageLabel, tapIds, preferredTapId, focused }: TrackCellProps) {
  const [open, setOpen] = useState(false);
  const moreRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const ref = useCloseOnOutside(open, close);
  useEffect(() => {
    if (open) menuRef.current?.querySelector<HTMLElement>('[role="menuitemcheckbox"]')?.focus();
  }, [open]);
  const on = tapIds.length > 0;
  const playing = row.versions.filter((version) => tapIds.includes(version.tapId));
  const set = (next: readonly string[]) => usePatchStore.getState().setTrackCell(row.id, stageId, next);
  const pick = (tapId: string) =>
    set(tapIds.includes(tapId) ? tapIds.filter((id) => id !== tapId) : [...tapIds, tapId]);
  const closeAndReturn = () => {
    close();
    moreRef.current?.focus();
  };
  const chip = on ? fxChipText(playing) : '';
  const toggleText = on ? L.cellOn(row.label, stageLabel) : L.cellOff(row.label, stageLabel);

  return (
    <div
      ref={ref}
      role="gridcell"
      data-stage={stageId}
      className={['track-cell', on ? 'on' : '', focused ? 'focus' : '', row.muted ? 'muted' : '', open ? 'open' : '']
        .filter(Boolean)
        .join(' ')}
      onKeyDown={(event) => {
        if (!open) return;
        if (event.key === 'Escape') {
          event.stopPropagation();
          closeAndReturn();
          return;
        }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          moveMenuFocus(menuRef.current, event.key === 'ArrowDown' ? 1 : -1);
        }
      }}
    >
      <button
        type="button"
        className="track-cell-toggle"
        aria-pressed={on}
        aria-label={toggleText}
        title={toggleText}
        onClick={() => set(on ? [] : [preferredTapId])}
      >
        {chip ? (
          <span className="track-cell-version" title={chip}>
            {chip}
          </span>
        ) : null}
      </button>
      {row.versions.length > 1 ? (
        <button
          ref={moreRef}
          type="button"
          className="track-cell-more"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={L.versionMenu(row.label, stageLabel)}
          title={L.versionMenu(row.label, stageLabel)}
          onClick={() => setOpen((value) => !value)}
        >
          {L.versionOpen}
        </button>
      ) : null}
      {open ? (
        <div ref={menuRef} className="track-menu" role="menu" aria-label={L.versionMenu(row.label, stageLabel)}>
          {row.versions.map((version) => (
            <button
              key={version.tapId}
              type="button"
              role="menuitemcheckbox"
              aria-checked={tapIds.includes(version.tapId)}
              className="track-menu-item"
              title={version.clean ? L.cleanTitle : version.shared ? L.sharedTitle : undefined}
              onClick={() => pick(version.tapId)}
            >
              <span className="track-menu-check" aria-hidden="true" />
              <span className="track-menu-name">{versionLabel(version)}</span>
              {version.shared ? <span className="track-menu-shared">{L.shared}</span> : null}
            </button>
          ))}
          <button type="button" role="menuitem" className="btn track-menu-done" onClick={closeAndReturn}>
            {L.versionClose}
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** Cells only redraw when their own data changes, not on every transport tick. */
export const TrackCell = memo(TrackCellView);
