import { useEffect, useRef, type RefObject } from 'react';
import { SHORTCUT_LABELS as L, type ShortcutRow } from './shortcut-labels';
import { useShortcutsOverlay } from './shortcuts-store';

function Keys({ keys }: { keys: ShortcutRow['keys'] }) {
  return (
    <span className="shortcut-keys">
      {keys.map((key, index) => (
        <span key={key} className="shortcut-key-wrap">
          {index > 0 ? <span className="shortcut-or">{L.or}</span> : null}
          <kbd className="shortcut-key">{key}</kbd>
        </span>
      ))}
    </span>
  );
}

/** Esc or "?" closes the list; focus goes back to where it was. */
function useCloseKeys(panelRef: RefObject<HTMLDivElement | null>, hide: () => void): void {
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' && event.key !== '?') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      hide();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      if (previous?.isConnected) previous.focus();
    };
  }, [panelRef, hide]);
}

function ShortcutsPanel() {
  const hide = useShortcutsOverlay((s) => s.hide);
  const panelRef = useRef<HTMLDivElement>(null);
  useCloseKeys(panelRef, hide);
  return (
    <div className="modal-backdrop" onClick={(event) => event.target === event.currentTarget && hide()}>
      <div
        ref={panelRef}
        className="export-modal shortcuts-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-title"
        tabIndex={-1}
      >
        <header className="modal-head">
          <h2 id="shortcuts-title">{L.title}</h2>
          <button type="button" className="btn modal-close" aria-label={L.closeTitle} title={L.closeTitle} onClick={hide}>
            {L.close}
          </button>
        </header>
        <div className="modal-body shortcuts-body">
          {L.groups.map((group) => (
            <section key={group.name} className="shortcuts-group" aria-label={group.name}>
              <h3>{group.name}</h3>
              <dl>
                {group.rows.map((row) => (
                  <div key={row.does} className="shortcut-row">
                    <dt>
                      <Keys keys={row.keys} />
                    </dt>
                    <dd>{row.does}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
          <p className="shortcuts-foot">{L.footnote}</p>
        </div>
      </div>
    </div>
  );
}

/** The keyboard shortcuts list, opened with "?" or from the SET menu. */
export function ShortcutsOverlay() {
  const open = useShortcutsOverlay((s) => s.open);
  return open ? <ShortcutsPanel /> : null;
}
