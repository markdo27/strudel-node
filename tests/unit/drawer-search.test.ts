import { describe, expect, it } from 'vitest';
import {
  DRAWER_GROUP_ORDER,
  drawerView,
  filterDrawerItems,
  groupDrawerItems,
  hasSearchQuery,
  normalizeSearch,
} from '../../src/components/drawer/drawer-search';
import { allDrawerItems, drawerItemsForTab, type DrawerItem } from '../../src/components/drawer/preset-catalog';
import { SOUND_PRESETS } from '../../src/presets/sound-presets';
import { TRANSITION_KITS } from '../../src/presets/transition-kits';

function item(id: string, group: DrawerItem['group'], name: string, description = '', keywords = ''): DrawerItem {
  const kind = group === 'kit' ? 'kit' : group === 'fx' ? 'fx' : 'sound';
  return { id, kind, name, description, tag: group.toUpperCase(), previewPresetId: kind === 'fx' ? null : id, group, keywords };
}

/** A catalog the size the drawer has to scale to: 55 rows across every group. */
function bigCatalog(): DrawerItem[] {
  return Array.from({ length: 55 }, (_, index) => {
    const group = DRAWER_GROUP_ORDER[index % DRAWER_GROUP_ORDER.length];
    return item(`p${index}`, group, `${group} sound ${index}`, `A ${group} for testing`);
  });
}

const SYNTH = [
  item('sub', 'bass', 'Rolling Sub', 'Deep low end that rolls under the kick', 'subBass bass warehouse'),
  item('acid', 'bass', 'Acid Line', 'Squelchy 303 line', 'acid303 bass acid'),
  item('pad', 'pad', 'Dark Pad', 'Wide chord wash', 'darkPad space minimal'),
  item('hat', 'hats', 'Open Hat', 'Off-beat hi-hat', 'hihat top warehouse'),
  item('kick', 'kick', 'Warehouse Kick', 'Punchy 909 style', 'kick pulse warehouse'),
  item('verb', 'fx', 'Big Room', 'Reverb that pushes things back', 'reverb minimal'),
  item('kit', 'kit', 'Build Kit', 'Riser and roll', 'tension'),
];

describe('drawer search', () => {
  it('matches name, role words, description and keywords, ignoring case and accents', () => {
    expect(filterDrawerItems(SYNTH, 'ACID').map((i) => i.id)).toEqual(['acid']);
    expect(filterDrawerItems(SYNTH, 'hi-hat').map((i) => i.id)).toEqual(['hat']);
    expect(filterDrawerItems(SYNTH, 'reverb').map((i) => i.id)).toEqual(['verb']);
    expect(filterDrawerItems(SYNTH, 'bass').map((i) => i.id)).toEqual(['sub', 'acid']);
    expect(filterDrawerItems(SYNTH, 'Phát').length).toBe(0);
    expect(normalizeSearch('Đàn Bass')).toBe('dan bass');
  });

  it('needs every word to match and puts names that start with the query first', () => {
    expect(filterDrawerItems(SYNTH, 'warehouse punchy').map((i) => i.id)).toEqual(['kick']);
    expect(filterDrawerItems(SYNTH, 'kick').map((i) => i.id)).toEqual(['kick', 'sub']);
  });

  it('an empty or blank query is no search and keeps every row in order', () => {
    expect(hasSearchQuery('   ')).toBe(false);
    expect(filterDrawerItems(SYNTH, '  ').map((i) => i.id)).toEqual(SYNTH.map((i) => i.id));
  });

  it('groups rows under headings in mix order, keeping row order inside a group', () => {
    const groups = groupDrawerItems(SYNTH);
    expect(groups.map((g) => g.group)).toEqual(['kick', 'hats', 'bass', 'pad', 'fx', 'kit']);
    expect(groups.find((g) => g.group === 'bass')?.items.map((i) => i.id)).toEqual(['sub', 'acid']);
  });

  it('scales to 55 presets: every row lands under exactly one heading', () => {
    const catalog = bigCatalog();
    const groups = groupDrawerItems(catalog);
    expect(groups).toHaveLength(DRAWER_GROUP_ORDER.length);
    expect(groups.reduce((sum, g) => sum + g.items.length, 0)).toBe(55);
    expect(filterDrawerItems(catalog, 'sound 4').map((i) => i.id)).toEqual(
      expect.arrayContaining(['p4', 'p40', 'p41', 'p49']),
    );
  });
});

describe('drawer view', () => {
  const everything = () => SYNTH;

  it('Suggested stays flat; other chips show headings when they hold more than one group', () => {
    expect(drawerView('suggested', SYNTH, everything, '').groups).toBeNull();
    const drums = drawerView('drums', SYNTH.slice(3, 5), everything, '');
    expect(drums.groups?.map((g) => g.group)).toEqual(['kick', 'hats']);
    expect(drawerView('fx', [SYNTH[5]], everything, '').groups).toBeNull();
  });

  it('searching from Suggested looks through every preset', () => {
    const view = drawerView('suggested', [SYNTH[4]], everything, 'pad');
    expect(view.searching).toBe(true);
    expect(view.items.map((i) => i.id)).toEqual(['pad']);
  });

  it('searching a chip stays in the chip and counts the matches elsewhere when it has none', () => {
    const view = drawerView('drums', SYNTH.slice(3, 5), everything, 'acid');
    expect(view.items).toHaveLength(0);
    expect(view.elsewhere).toBe(1);
  });
});

describe('drawer catalog groups', () => {
  it('every real preset and kit gets a heading, and new sounds need no list edits', () => {
    const items = allDrawerItems();
    expect(items).toHaveLength(SOUND_PRESETS.length + TRANSITION_KITS.length);
    expect(items.every((i) => DRAWER_GROUP_ORDER.includes(i.group))).toBe(true);
    const drums = drawerItemsForTab('drums', 'main', []);
    const synth = drawerItemsForTab('synth', 'main', []);
    const fx = drawerItemsForTab('fx', 'main', []);
    expect(drums.length + synth.length + fx.length).toBe(SOUND_PRESETS.length);
    expect(drums.every((i) => ['kick', 'hats', 'perc'].includes(i.group))).toBe(true);
  });
});
