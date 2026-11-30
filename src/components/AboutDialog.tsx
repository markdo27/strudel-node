import { useEffect, useRef } from 'react';
import { ABOUT_LABELS as L } from './ui-labels';

const STRUDEL_URL = 'https://strudel.cc';
const SOURCE_URL = 'https://github.com/markdo27/strudel-node';
const LICENSE_URL = `${SOURCE_URL}/blob/main/LICENSE`;
const REACT_FLOW_URL = 'https://reactflow.dev';

const EXTERNAL = { target: '_blank', rel: 'noreferrer noopener' } as const;

interface AboutDialogProps {
  onClose: () => void;
}

/** About and credits, opened from the project menu. Esc closes; focus goes back to where it was. */
export function AboutDialog({ onClose }: AboutDialogProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, [onClose]);

  return (
    <div className="modal-backdrop" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div
        ref={panelRef}
        className="export-modal about-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="about-title"
        tabIndex={-1}
      >
        <header className="modal-head">
          <h2 id="about-title">{L.title}</h2>
          <button type="button" className="btn modal-close" aria-label={L.closeTitle} title={L.closeTitle} onClick={onClose}>
            {L.close}
          </button>
        </header>
        <div className="modal-body about-body">
          <p className="about-text">{L.body}</p>
          <h3 className="about-head">{L.creditsHead}</h3>
          <ul className="about-links">
            <li>
              <a href={STRUDEL_URL} {...EXTERNAL}>{L.engine}</a>
            </li>
            <li>
              <a href={REACT_FLOW_URL} {...EXTERNAL}>{L.canvas}</a>
            </li>
            <li>
              <a href={SOURCE_URL} {...EXTERNAL}>{L.source}</a>
            </li>
            <li>
              <a href={LICENSE_URL} {...EXTERNAL}>{L.license}</a>
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}

export default AboutDialog;
