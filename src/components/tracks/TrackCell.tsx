import { memo, useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import type { TrackRow, TrackVersion } from '../../model/arrangement';
import { usePatchStore } from '../../store/usePatchStore';
import { useFittingLabel } from './clip-fit';
import { moveMenuFocus, useCloseOnOutside } from './menu-keys';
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
  /** Length of the part in bars; draws faint phrase lines behind the clip. */
  bars?: number;
}

export function versionLabel(version: TrackVersion): string {
  return version.clean ? L.clean : version.fxLabels.join(L.versionArrow);
}

/** Names of the FX versions playing in a cell; empty when only the clean sound plays. */
export function fxChipText(playing: readonly TrackVersion[]): string {
  const fxVersions = playing.filter((version) => !version.clean);
  return fxVersions.map(versionLabel).join(' + ');
}

function lastWords(label: string): string {
  const words = label.trim().split(/\s+/);
  const last = words[words.length - 1] ?? '';
  return last.length <= 2 && 1 < words.length ? words.slice(-2).join(' ') : last;
}

/** A shorter clip text for narrow clips: the last word of the last FX on each version. */
export function fxShortText(playing: readonly TrackVersion[]): string {
  const fxVersions = playing.filter((version) => !version.clean && version.fxLabels.length > 0);
  const words = fxVersions.map((version) => lastWords(version.fxLabels[version.fxLabels.length - 1]));
  return words.join(' + ');
}

/** The narrowest clip text: an FX badge, with a count when more than one FX version plays. */
export function fxBadgeText(playing: readonly TrackVersion[]): string {
  const count = playing.filter((version) => !version.clean).length;
  if (count === 0) return '';
  return count > 1 ? `${L.fxBadge} ${L.fxMore(count - 1)}` : L.fxBadge;
}

/** Clip text from fullest to shortest; the clip shows the first one that fits. */
function clipLadder(playing: readonly TrackVersion[]): string[] {
  const full = fxChipText(playing);
  if (!full) return [];
  const steps = [full, fxShortText(playing), fxBadgeText(playing)].filter(Boolean);
  return steps.filter((text, index) => steps.indexOf(text) === index);
}

/** One grid cell: is this sound in this part, and which version of it (clean or through FX). */
function TrackCellView({ row, stageId, stageLabel, tapIds, preferredTapId, focused, bars }: TrackCellProps) {
  const [open, setOpen] = useState(false);
  const moreRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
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
  const ladder = on ? clipLadder(playing) : [];
  const step = useFittingLabel(toggleRef, ladder);
  const hasMore = row.versions.length > 1;
  const toggleText = on ? L.cellOn(row.label, stageLabel) : L.cellOff(row.label, stageLabel);

  return (
    <div
      ref={ref}
      role="gridcell"
      data-stage={stageId}
      style={bars ? ({ '--bars': bars } as CSSProperties) : undefined}
      className={[
        'track-cell',
        on ? 'on' : '',
        focused ? 'focus' : '',
        row.muted ? 'muted' : '',
        open ? 'open' : '',
        hasMore ? 'has-more' : '',
      ]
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
        ref={toggleRef}
        type="button"
        className="track-cell-toggle"
        aria-pressed={on}
        aria-label={toggleText}
        title={toggleText}
        onClick={() => set(on ? [] : [preferredTapId])}
      >
        {chip ? (
          <span className="track-cell-version" title={chip} data-step={step}>
            {ladder[step] ?? chip}
          </span>
        ) : null}
      </button>
      {hasMore ? (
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
