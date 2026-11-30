// SPDX-License-Identifier: AGPL-3.0-or-later
import type { DrawerGroup, DrawerItem, DrawerTabId } from './preset-catalog';

/** Headings run from the bottom of the mix up: drums, then bass and pads, then effects and kits. */
export const DRAWER_GROUP_ORDER: readonly DrawerGroup[] = ['kick', 'hats', 'perc', 'bass', 'acid', 'pad', 'stab', 'fx', 'kit'];

/** Words a producer might type for each group that the presets themselves may not use. */
const GROUP_WORDS: Readonly<Record<DrawerGroup, string>> = {
  kick: 'kick kicks drum bd',
  hats: 'hats hat hihat hi-hat cymbal top',
  perc: 'perc percussion snare clap rim drum',
  bass: 'bass sub low',
  acid: 'acid 303 squelch lead',
  pad: 'pad pads chord atmosphere space',
  stab: 'stab stabs chord',
  fx: 'fx effect effects',
  kit: 'kit kits transition',
};

/** Lower case, accents and marks dropped, so "Hi-Hat", "hihat" and "hí" all compare plainly. */
export function normalizeSearch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase();
}

function searchTokens(query: string): string[] {
  return normalizeSearch(query).split(/\s+/).filter(Boolean);
}

function haystack(item: DrawerItem): string {
  return normalizeSearch(
    [item.name, item.tag, item.description, item.keywords, GROUP_WORDS[item.group]].join(' '),
  );
}

/** True when the box holds something to search for. */
export function hasSearchQuery(query: string): boolean {
  return searchTokens(query).length > 0;
}

/**
 * Rows that match every word of the query, in their original order. Names with a word that starts
 * with the query come first, so "kick" lists the kicks above a bass that only mentions the kick.
 */
export function filterDrawerItems(items: readonly DrawerItem[], query: string): DrawerItem[] {
  const tokens = searchTokens(query);
  if (tokens.length === 0) return [...items];
  const matches = items.filter((item) => {
    const text = haystack(item);
    return tokens.every((token) => text.includes(token));
  });
  const first = tokens[0];
  const nameHit = (item: DrawerItem) =>
    normalizeSearch(item.name)
      .split(/[\s-]+/)
      .some((word) => word.startsWith(first));
  return [...matches.filter(nameHit), ...matches.filter((item) => !nameHit(item))];
}

export interface DrawerItemGroup {
  group: DrawerGroup;
  items: DrawerItem[];
}

/** Rows split under their headings, headings in mix order, rows in the order they came. */
export function groupDrawerItems(items: readonly DrawerItem[]): DrawerItemGroup[] {
  return DRAWER_GROUP_ORDER.map((group) => ({ group, items: items.filter((item) => item.group === group) })).filter(
    (entry) => entry.items.length > 0,
  );
}

export interface DrawerView {
  searching: boolean;
  items: DrawerItem[];
  /** Headings to show, or null for one flat list (Suggested, or a single heading). */
  groups: DrawerItemGroup[] | null;
  /** When a chip has no match: how many the whole catalog has, so the drawer can offer them. */
  elsewhere: number;
}

/**
 * What the drawer lists. Suggested is a short flat list; searching from it looks through every
 * preset. Any other chip searches inside itself and shows its rows under role headings.
 */
export function drawerView(
  tab: DrawerTabId,
  tabItems: readonly DrawerItem[],
  everything: () => readonly DrawerItem[],
  query: string,
): DrawerView {
  const searching = hasSearchQuery(query);
  if (!searching) {
    const groups = tab === 'suggested' ? null : groupDrawerItems(tabItems);
    return { searching, items: [...tabItems], groups: groups && groups.length > 1 ? groups : null, elsewhere: 0 };
  }
  const items = filterDrawerItems(tab === 'suggested' ? everything() : tabItems, query);
  const groups = groupDrawerItems(items);
  const elsewhere = items.length === 0 && tab !== 'suggested' ? filterDrawerItems(everything(), query).length : 0;
  return { searching, items, groups: groups.length > 1 ? groups : null, elsewhere };
}
