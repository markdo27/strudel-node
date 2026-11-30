import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { STARTER_RIGS } from '../presets/starter-rigs';
import { useAnchoredPopover } from './anchored-popover';
import { useGuidePrefs } from '../store/guide-prefs';
import { usePatchStore } from '../store/usePatchStore';
import { PROJECT_LABELS as P } from './onboarding-labels';
import { SHORTCUT_LABELS } from './shortcuts/shortcut-labels';
import { useShortcutsOverlay } from './shortcuts/shortcuts-store';
import { useTourStore } from './tour/tour-model';
import { AboutDialog } from './AboutDialog';
import { ABOUT_LABELS, TRANSPORT_LABELS } from './ui-labels';

const ITEM_SELECTOR = '[role^="menuitem"]';

/** Loading a set replaces the work on screen; the toast says how to get it back. */
export const loadedSetToast = (name: string): string => `Loaded ${name}. Undo to go back`;

function loadStarter(rigId: string, name: string): void {
  const store = usePatchStore.getState();
  store.loadRig(rigId);
  if (usePatchStore.getState().doc.meta.name === name) store.showToast('info', loadedSetToast(name));
}

function menuItems(menu: HTMLElement | null): HTMLElement[] {
  return menu ? [...menu.querySelectorAll<HTMLElement>(ITEM_SELECTOR)] : [];
}

/** Arrow keys walk the menu and wrap; Home and End jump to the ends. */
function moveFocus(menu: HTMLElement | null, key: string): void {
  const items = menuItems(menu);
  if (items.length === 0) return;
  const index = items.indexOf(document.activeElement as HTMLElement);
  const last = items.length - 1;
  const next =
    key === 'Home' ? 0 : key === 'End' ? last : key === 'ArrowDown' ? (index + 1) % items.length : (index - 1 + items.length) % items.length;
  // preventScroll: focusing must never scroll the top bar under the open menu.
  items[next].focus({ preventScroll: true });
}

const NAV_KEYS = new Set(['ArrowDown', 'ArrowUp', 'Home', 'End']);

/** The project menu: new empty song, the starter sets, the guide, shortcuts, and about and credits. */
export function SetMenu() {
  const [open, setOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const closeAbout = useCallback(() => setAboutOpen(false), []);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const menuStyle = useAnchoredPopover(open, buttonRef, menuRef);
  const setName = usePatchStore((s) => s.doc.meta.name);
  const currentRigId = STARTER_RIGS.find((rig) => rig.name === setName)?.id ?? null;

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) buttonRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    menuItems(menuRef.current)[0]?.focus({ preventScroll: true });
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      // The list lives in a portal on <body>, outside the wrapper.
      if (!wrapRef.current?.contains(target) && !menuRef.current?.contains(target)) close(false);
    };
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [open, close]);

  const run = (action: () => void) => {
    close(true);
    action();
  };

  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      close(true);
    } else if (event.key === 'Tab') {
      close(false);
    } else if (NAV_KEYS.has(event.key)) {
      event.preventDefault();
      moveFocus(menuRef.current, event.key);
    }
  };

  return (
    <div className="set-menu" ref={wrapRef}>
      <button
        ref={buttonRef}
        type="button"
        className={`btn set-menu-btn ${open ? 'active' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        title={P.setMenuTitle}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && !open) {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span className="set-menu-label">{P.setMenu}</span>
        <span className="set-menu-name">{setName || TRANSPORT_LABELS.mySet}</span>
        <span className="set-menu-caret" aria-hidden="true">
          ▾
        </span>
      </button>
      {open ? createPortal(
        <div ref={menuRef} className="set-menu-list" role="menu" aria-label={P.menu} style={menuStyle} onKeyDown={onMenuKey}>
          <button
            type="button"
            role="menuitem"
            className="set-menu-item"
            title={P.newSongTitle}
            onClick={() => run(() => usePatchStore.getState().newProject())}
          >
            {P.newSong}
          </button>
          <div className="set-menu-group" role="group" aria-label={P.starters}>
            <div className="set-menu-heading" aria-hidden="true">
              {P.starters}
            </div>
            {STARTER_RIGS.map((rig) => (
              <button
                key={rig.id}
                type="button"
                role="menuitemradio"
                aria-checked={rig.id === currentRigId}
                className="set-menu-item set-menu-rig"
                title={rig.description}
                onClick={() => run(() => loadStarter(rig.id, rig.name))}
              >
                <span className="set-menu-check" aria-hidden="true" />
                {rig.name}
              </button>
            ))}
          </div>
          <button
            type="button"
            role="menuitem"
            className="set-menu-item"
            title={P.showGuideTitle}
            onClick={() =>
              run(() => {
                useGuidePrefs.getState().resetDismiss();
                useTourStore.getState().start();
              })
            }
          >
            {P.showGuide}
          </button>
          <button
            type="button"
            role="menuitem"
            className="set-menu-item"
            title={SHORTCUT_LABELS.menuItemTitle}
            onClick={() => run(() => useShortcutsOverlay.getState().show())}
          >
            {SHORTCUT_LABELS.menuItem}
          </button>
          <div className="set-menu-divider" role="separator" />
          <button
            type="button"
            role="menuitem"
            className="set-menu-item"
            title={ABOUT_LABELS.menuItemTitle}
            onClick={() => run(() => setAboutOpen(true))}
          >
            {ABOUT_LABELS.menuItem}
          </button>
        </div>,
        document.body,
      ) : null}
      {aboutOpen ? createPortal(<AboutDialog onClose={closeAbout} />, document.body) : null}
    </div>
  );
}
