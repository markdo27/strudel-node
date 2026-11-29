import type { KeyboardEvent } from 'react';
import { useViewStore, type StudioView } from '../../store/view';
import { VIEW_LABELS as L } from './tracks-labels';

const TABS: readonly { view: StudioView; label: string; title: string }[] = [
  { view: 'tracks', label: L.tracks, title: L.tracksTitle },
  { view: 'split', label: L.split, title: L.splitTitle },
  { view: 'sound', label: L.sound, title: L.soundTitle },
];

const TAB_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'Home', 'End']);

function nextTabIndex(key: string, index: number): number {
  if (key === 'Home') return 0;
  if (key === 'End') return TABS.length - 1;
  return (index + (key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length;
}

/** Arrow keys walk the tabs and wrap; Home and End jump to the ends. */
function onTabKey(event: KeyboardEvent<HTMLDivElement>, view: StudioView): void {
  if (!TAB_KEYS.has(event.key)) return;
  event.preventDefault();
  const next = TABS[nextTabIndex(event.key, TABS.findIndex((tab) => tab.view === view))];
  useViewStore.getState().setView(next.view);
  document.getElementById(`view-tab-${next.view}`)?.focus();
}

/** Switches between the song structure (TRACKS), both side by side (SPLIT) and the card canvas (SOUND). */
export function ViewTabs() {
  const view = useViewStore((s) => s.view);
  return (
    <div className="view-tabs" role="tablist" aria-label={L.group} onKeyDown={(event) => onTabKey(event, view)}>
      {TABS.map((tab) => (
        <button
          key={tab.view}
          type="button"
          role="tab"
          id={`view-tab-${tab.view}`}
          aria-selected={view === tab.view}
          tabIndex={view === tab.view ? 0 : -1}
          aria-controls="studio-view"
          className={`view-tab ${view === tab.view ? 'on' : ''}`}
          title={tab.title}
          onClick={() => useViewStore.getState().setView(tab.view)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
