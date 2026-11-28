import type { KeyboardEvent } from 'react';
import { useViewStore, type StudioView } from '../../store/view';
import { VIEW_LABELS as L } from './tracks-labels';

const TABS: readonly { view: StudioView; label: string; title: string }[] = [
  { view: 'tracks', label: L.tracks, title: L.tracksTitle },
  { view: 'sound', label: L.sound, title: L.soundTitle },
];

/** Switches between the song structure (TRACKS) and the sound shaping canvas (SOUND). */
function onTabKey(event: KeyboardEvent<HTMLDivElement>, view: StudioView): void {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  event.preventDefault();
  const index = TABS.findIndex((tab) => tab.view === view);
  const next = TABS[(index + (event.key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length];
  useViewStore.getState().setView(next.view);
  document.getElementById(`view-tab-${next.view}`)?.focus();
}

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
