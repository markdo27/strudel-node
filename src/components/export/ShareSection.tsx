import { useState } from 'react';
import { encodePatchToHash } from '../../store/persistence';
import { usePatchStore } from '../../store/usePatchStore';
import { EXPORT_LABELS as L } from '../ui-labels';
import { copyText } from './download';

export function ShareSection() {
  const [link, setLink] = useState('');
  const [message, setMessage] = useState('');
  const share = async () => {
    const encoded = encodePatchToHash(usePatchStore.getState().doc);
    if (!encoded.ok) { setLink(''); setMessage(L.linkTooBig); return; }
    const url = new URL(window.location.href);
    url.hash = encoded.hash;
    const next = url.toString();
    setLink(next);
    setMessage(await copyText(next) ? L.copied : L.copyFallback);
  };
  return <section className="export-section">
    <h3>{L.shareHead}</h3><p>{L.shareNote}</p>
    <button type="button" className="btn" data-action="share" onClick={() => { void share(); }}>{L.share}</button>
    {link ? <input className="share-field" readOnly aria-label={L.shareField} value={link} onFocus={(e) => e.target.select()} /> : null}
    {message ? <p className="modal-banner" role="status">{message}</p> : null}
  </section>;
}
