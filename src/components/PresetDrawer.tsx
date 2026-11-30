import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { PatchDocument, StageKind } from '../model/schema';
import { usePatchStore } from '../store/usePatchStore';
import { useFocusStage } from './drawer/focus-stage';
import {
  DRAWER_TABS,
  allDrawerItems,
  drawerItemsForTab,
  missingRolesForStage,
  type DrawerTabId,
} from './drawer/preset-catalog';
import { fxTargetFor } from './drawer/drawer-actions';
import { parseSongContext, songContextKey } from './drawer/suggested-context';
import { focusFirstRow, moveRowFocus } from './drawer/drawer-keys';
import { drawerView } from './drawer/drawer-search';
import { DRAWER_SEARCH_ID, DrawerSearch } from './drawer/DrawerSearch';
import { DrawerResults } from './drawer/DrawerResults';
import { useDrawerUi } from './drawer/drawer-ui';
import { cachedTopology } from './graph/topology-cache';
import { DRAWER_LABELS } from './ui-labels';

const PANEL_ID = 'drawer-panel';
const tabId = (tab: DrawerTabId) => `drawer-tab-${tab}`;

/** The parts the stage still wants, as one string so React only re-renders when they change. */
function missingRolesKey(doc: PatchDocument, stageId: string | undefined, kind: StageKind | undefined): string {
  if (!stageId || !kind) return '';
  const present = cachedTopology(doc).stageRoles[stageId] ?? new Set<string>();
  return missingRolesForStage(kind, present).join(' ');
}

/** Arrow keys walk the tabs (wrapping), Home and End jump to the ends. */
function nextTabIndex(key: string, index: number): number | null {
  const last = DRAWER_TABS.length - 1;
  if (key === 'ArrowRight') return index === last ? 0 : index + 1;
  if (key === 'ArrowLeft') return index === 0 ? last : index - 1;
  if (key === 'Home') return 0;
  if (key === 'End') return last;
  return null;
}

function CollapsedRail({ onExpand }: { onExpand: () => void }) {
  return (
    <aside className="preset-drawer is-collapsed" aria-label={DRAWER_LABELS.region}>
      <button
        type="button"
        className="btn drawer-toggle"
        data-action="expand"
        aria-expanded={false}
        title={DRAWER_LABELS.expandTitle}
        onClick={onExpand}
      >
        {DRAWER_LABELS.expand}
      </button>
      <span className="drawer-rail-label">{DRAWER_LABELS.heading}</span>
    </aside>
  );
}

/** Up and Down inside the list walk the rows; Up from the first row goes back to search. */
function onPanelKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  const moved = moveRowFocus(event.currentTarget, event.target as Element, event.key === 'ArrowUp' ? -1 : 1);
  if (moved === 'none') return;
  event.preventDefault();
  if (moved === 'top') document.getElementById(DRAWER_SEARCH_ID)?.focus();
}

/** Left drawer of presets and kits that follows the stage in focus. */
export function PresetDrawer() {
  const collapsed = useDrawerUi((s) => s.collapsed);
  const setCollapsed = useDrawerUi((s) => s.setCollapsed);
  const [tab, setTab] = useState<DrawerTabId>('suggested');
  const [query, setQuery] = useState('');
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const panelRef = useRef<HTMLDivElement>(null);
  const focus = useFocusStage();
  const missing = usePatchStore((s) => missingRolesKey(s.doc, focus?.id, focus?.kind));
  const songKey = usePatchStore((s) => (tab === 'suggested' ? songContextKey(s.doc, focus?.id) : ''));
  const stageKind = focus?.kind ?? 'main';
  const stageLabel = focus?.label ?? DRAWER_LABELS.noStage;
  // Plain strings from the store, so the drawer only re-renders when the effect target changes.
  const fxAfterId = usePatchStore((s) => fxTargetFor(s.doc, s.selectedNodeId)?.id ?? '');
  const fxAfterLabel = usePatchStore((s) => fxTargetFor(s.doc, s.selectedNodeId)?.label ?? '');
  // On the FX tab, + Add follows the sound, so the heading names that sound.
  const showFxTarget = tab === 'fx' && fxAfterLabel !== '';
  const fxTarget = useMemo(() => (fxAfterId ? { id: fxAfterId, label: fxAfterLabel } : null), [fxAfterId, fxAfterLabel]);

  const view = useMemo(
    () =>
      drawerView(
        tab,
        drawerItemsForTab(tab, stageKind, missing.split(' ').filter(Boolean), parseSongContext(songKey)),
        allDrawerItems,
        query,
      ),
    [tab, stageKind, missing, songKey, query],
  );

  if (collapsed) return <CollapsedRail onExpand={() => setCollapsed(false)} />;

  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = nextTabIndex(event.key, index);
    if (next === null) return;
    event.preventDefault();
    setTab(DRAWER_TABS[next]);
    tabRefs.current[next]?.focus();
  };

  return (
    <aside className="preset-drawer" aria-label={DRAWER_LABELS.region}>
      <div className="drawer-head">
        <span className="drawer-heading">{DRAWER_LABELS.heading}</span>
        <span className="drawer-for" title={showFxTarget ? DRAWER_LABELS.forSoundTitle : DRAWER_LABELS.forStageTitle}>
          {DRAWER_LABELS.forStage(showFxTarget ? fxAfterLabel : stageLabel)}
        </span>
        <button
          type="button"
          className="btn drawer-toggle"
          data-action="collapse"
          aria-expanded={true}
          title={DRAWER_LABELS.collapseTitle}
          onClick={() => setCollapsed(true)}
        >
          {DRAWER_LABELS.collapse}
        </button>
      </div>
      <DrawerSearch
        query={query}
        onQuery={setQuery}
        onArrowDown={() => focusFirstRow(panelRef.current)}
        controls={PANEL_ID}
      />
      <div className="drawer-tabs" role="tablist" aria-label={DRAWER_LABELS.tabsGroup}>
        {DRAWER_TABS.map((id, index) => (
          <button
            key={id}
            ref={(element) => {
              tabRefs.current[index] = element;
            }}
            type="button"
            role="tab"
            id={tabId(id)}
            className="drawer-tab"
            aria-selected={id === tab}
            aria-controls={PANEL_ID}
            tabIndex={id === tab ? 0 : -1}
            title={DRAWER_LABELS.tabTitles[id]}
            onClick={() => setTab(id)}
            onKeyDown={(event) => onTabKeyDown(event, index)}
          >
            {DRAWER_LABELS.tabs[id]}
          </button>
        ))}
      </div>
      <div
        ref={panelRef}
        className="drawer-panel"
        role="tabpanel"
        id={PANEL_ID}
        aria-labelledby={tabId(tab)}
        onKeyDown={onPanelKeyDown}
      >
        <DrawerResults
          view={view}
          query={query}
          tabName={tab === 'suggested' ? null : DRAWER_LABELS.tabs[tab]}
          stageId={focus?.id}
          stageLabel={stageLabel}
          fxTarget={fxTarget}
          onClear={() => {
            setQuery('');
            document.getElementById(DRAWER_SEARCH_ID)?.focus();
          }}
          onSearchEverywhere={() => setTab('suggested')}
        />
      </div>
      <p className="drawer-hint">
        <span>{DRAWER_LABELS.dragHint}</span>
        <span>{DRAWER_LABELS.dragHintFx}</span>
      </p>
    </aside>
  );
}

export default PresetDrawer;
