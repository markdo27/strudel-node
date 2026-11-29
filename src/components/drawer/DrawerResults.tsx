import { Fragment } from 'react';
import { DRAWER_LABELS } from '../ui-labels';
import type { FxTarget } from './drawer-actions';
import type { DrawerView } from './drawer-search';
import { PresetItem } from './PresetItem';
import type { DrawerItem } from './preset-catalog';

interface RowContext {
  stageId: string | undefined;
  stageLabel: string;
  fxTarget: FxTarget | null;
}

interface DrawerResultsProps extends RowContext {
  view: DrawerView;
  query: string;
  /** The open chip's name, for "3 matches in Drums". Null on Suggested, which searches everything. */
  tabName: string | null;
  onClear: () => void;
  onSearchEverywhere: () => void;
}

function Rows({ items, context }: { items: readonly DrawerItem[]; context: RowContext }) {
  return (
    <ul className="preset-list">
      {items.map((item) => (
        <PresetItem
          key={item.id}
          item={item}
          stageId={context.stageId}
          stageLabel={context.stageLabel}
          fxTarget={context.fxTarget}
        />
      ))}
    </ul>
  );
}

function NoMatch({ query, elsewhere, onClear, onSearchEverywhere }: Omit<DrawerResultsProps, keyof RowContext | 'view' | 'tabName'> & { elsewhere: number }) {
  return (
    <div className="drawer-empty is-search">
      <p role="status">{DRAWER_LABELS.noMatch(query.trim())}</p>
      <p className="drawer-empty-tip">{DRAWER_LABELS.noMatchTip}</p>
      <div className="drawer-empty-actions">
        {elsewhere > 0 ? (
          <button type="button" className="btn accent" data-action="search-everywhere" onClick={onSearchEverywhere}>
            {DRAWER_LABELS.searchEverywhere(elsewhere)}
          </button>
        ) : null}
        <button type="button" className="btn" data-action="clear-search" onClick={onClear}>
          {DRAWER_LABELS.clearSearchButton}
        </button>
      </div>
    </div>
  );
}

/** The rows of the open chip or of a search: under role headings when there are several. */
export function DrawerResults({ view, query, tabName, onClear, onSearchEverywhere, ...context }: DrawerResultsProps) {
  const count = view.searching ? (
    <p className="drawer-count" role="status">
      {tabName ? DRAWER_LABELS.matchesIn(view.items.length, tabName) : DRAWER_LABELS.matches(view.items.length)}
    </p>
  ) : null;
  if (view.items.length === 0) {
    if (!view.searching) return <p className="drawer-empty">{DRAWER_LABELS.empty}</p>;
    // The empty state says it in words, so no "0 matches" line above it.
    return <NoMatch query={query} elsewhere={view.elsewhere} onClear={onClear} onSearchEverywhere={onSearchEverywhere} />;
  }
  if (!view.groups) {
    return (
      <>
        {count}
        <Rows items={view.items} context={context} />
      </>
    );
  }
  return (
    <>
      {count}
      {view.groups.map(({ group, items }) => (
        <Fragment key={group}>
          <h3 className="drawer-group-head" data-group={group}>
            {DRAWER_LABELS.groups[group]}
            <span className="drawer-group-count">{items.length}</span>
          </h3>
          <Rows items={items} context={context} />
        </Fragment>
      ))}
    </>
  );
}
