import { useEffect, useRef } from 'react';
import type { AbletonExporter } from '../export/types';
import { AbletonSection } from './export/AbletonSection';
import { FileSection } from './export/FileSection';
import { PatternSection } from './export/PatternSection';
import { RecordingSection } from './export/RecordingSection';
import { ShareSection } from './export/ShareSection';
import { EXPORT_LABELS as L } from './ui-labels';

interface ExportModalProps { onClose: () => void; exporter?: AbletonExporter }
const FOCUSABLE = 'button:not(:disabled), a[href], input:not(:disabled):not([type="hidden"]), textarea, select, [tabindex="0"]';

/** The playing set stays alive behind the dialog. All keyboard focus stays inside it. */
export function ExportModal({ onClose, exporter }: ExportModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    panel?.querySelector<HTMLButtonElement>('button')?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); closeRef.current(); return; }
      if (event.key !== 'Tab' || !panel) return;
      const nodes = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((element) => !element.hidden);
      const first = nodes[0], last = nodes[nodes.length - 1];
      if (!first) { event.preventDefault(); panel.focus(); return; }
      if (event.shiftKey && (document.activeElement === first || !panel.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !panel.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', keydown, true);
    return () => { window.removeEventListener('keydown', keydown, true); if (previous?.isConnected) previous.focus(); };
  }, []);
  return <div className="modal-backdrop" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="export-modal" ref={panelRef} role="dialog" aria-modal="true" aria-labelledby="export-modal-title" tabIndex={-1}>
      <header className="modal-head"><h2 id="export-modal-title">{L.title}</h2><button type="button" className="btn modal-close" aria-label={L.closeTitle} onClick={onClose}>{L.close}</button></header>
      <div className="modal-body">
        <RecordingSection /><FileSection /><ShareSection />
        <div className="export-group-head"><h3>{L.producersHead}</h3><p>{L.producersNote}</p></div>
        <AbletonSection exporter={exporter} /><PatternSection />
      </div>
    </div>
  </div>;
}

export default ExportModal;
