import { useMemo, useState } from 'react';
import { compileFullSongPatternCode } from '../../compiler/strudel-compiler';
import { usePatchStore } from '../../store/usePatchStore';
import { EXPORT_LABELS as L } from '../ui-labels';
import { copyText } from './download';

function PatternContent() {
  const doc = usePatchStore((s) => s.doc);
  const code = useMemo(() => compileFullSongPatternCode(doc), [doc]);
  const [message, setMessage] = useState('');
  return <div id="pattern-content">
    <p>{L.patternNote}</p>
    <textarea className="pattern-field" readOnly aria-label={L.patternField} value={code} onFocus={(e) => e.target.select()} />
    <button type="button" className="btn" data-action="copy-pattern" onClick={() => {
      void copyText(code).then((ok) => setMessage(ok ? L.patternCopied : L.patternFallback));
    }}>{L.copyPattern}</button>
    {message ? <p className="modal-banner" role="status">{message}</p> : null}
  </div>;
}

export function PatternSection() {
  const [open, setOpen] = useState(false);
  return <section className="export-section pattern-section">
    <button type="button" className="pattern-toggle" data-action="pattern-toggle" aria-expanded={open} aria-controls="pattern-content" onClick={() => setOpen(!open)}>
      <span>{L.patternToggle}</span><span aria-hidden="true">{open ? L.foldOpen : L.foldClosed}</span>
    </button>
    {open ? <PatternContent /> : null}
  </section>;
}
