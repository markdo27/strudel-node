/** Words for the keyboard shortcuts overlay ("?") and the SET menu item that opens it. */

export interface ShortcutRow {
  keys: readonly string[];
  does: string;
}

export const SHORTCUT_LABELS = {
  title: 'Keyboard shortcuts',
  region: 'Keyboard shortcuts',
  close: 'Close',
  closeTitle: 'Close (Esc)',
  menuItem: 'Keyboard shortcuts',
  menuItemTitle: 'Every key you can press, also opened with ?',
  footnote: 'Keys do nothing while you type in a box.',
  or: 'or',
  groups: [
    {
      name: 'Play',
      rows: [
        { keys: ['Space'], does: 'Play or stop' },
        { keys: ['1 - 9'], does: 'Jump to part 1 to 9' },
        { keys: ['←', '→'], does: 'Previous or next part' },
      ],
    },
    {
      name: 'Tracks and cards',
      rows: [
        { keys: ['M'], does: 'Mute the picked row or card' },
        { keys: ['S'], does: 'Solo the picked row or card' },
        { keys: ['V'], does: 'Switch between TRACKS and SOUND' },
        { keys: ['B'], does: 'SPLIT: SOUND and TRACKS side by side' },
        { keys: ['C'], does: 'Show or hide the CODE panel' },
        { keys: ['/'], does: 'Search the presets' },
        { keys: ['Delete'], does: 'Remove the picked card or cable' },
      ],
    },
    {
      name: 'Edit',
      rows: [
        { keys: ['Ctrl + Z'], does: 'Undo' },
        { keys: ['Ctrl + Y', 'Ctrl + Shift + Z'], does: 'Redo' },
        { keys: ['Ctrl + Enter'], does: 'Run your code in the CODE panel' },
        { keys: ['?'], does: 'Show this list' },
        { keys: ['Esc'], does: 'Close this list or drop the selection' },
      ],
    },
  ] as readonly { name: string; rows: readonly ShortcutRow[] }[],
} as const;
