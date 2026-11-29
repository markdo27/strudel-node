import { useEffect, useRef, type KeyboardEvent } from 'react';
import { DRAWER_LABELS } from '../ui-labels';
import { useDrawerUi } from './drawer-ui';

export const DRAWER_SEARCH_ID = 'drawer-search';

interface DrawerSearchProps {
  query: string;
  onQuery: (query: string) => void;
  /** Down arrow: the keyboard goes to the first result. */
  onArrowDown: () => void;
  /** The results the box filters, for screen readers. */
  controls: string;
}

/** The drawer's search box. Esc clears it, a second Esc hands the keyboard back to the studio. */
export function DrawerSearch({ query, onQuery, onArrowDown, controls }: DrawerSearchProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const focusTick = useDrawerUi((s) => s.searchFocusTick);

  useEffect(() => {
    if (focusTick === 0) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusTick]);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (query !== '') onQuery('');
      else event.currentTarget.blur();
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      onArrowDown();
    }
  };

  return (
    <div className="drawer-search">
      <input
        ref={inputRef}
        id={DRAWER_SEARCH_ID}
        type="search"
        className="drawer-search-input"
        value={query}
        placeholder={DRAWER_LABELS.searchPlaceholder}
        aria-label={DRAWER_LABELS.searchLabel}
        aria-controls={controls}
        title={DRAWER_LABELS.searchTitle}
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => onQuery(event.target.value)}
        onKeyDown={onKeyDown}
      />
      {query !== '' ? (
        <button
          type="button"
          className="btn drawer-search-clear"
          data-action="clear-search"
          title={DRAWER_LABELS.clearSearchTitle}
          aria-label={DRAWER_LABELS.clearSearchTitle}
          onClick={() => {
            onQuery('');
            inputRef.current?.focus();
          }}
        >
          {DRAWER_LABELS.clearSearch}
        </button>
      ) : (
        <kbd className="drawer-search-key" aria-hidden="true">
          {DRAWER_LABELS.searchKey}
        </kbd>
      )}
    </div>
  );
}
