import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { MAX_PATCH_JSON_BYTES, parsePatchJson, serializePatchJson } from '../../store/persistence';
import { usePatchStore } from '../../store/usePatchStore';
import { EXPORT_LABELS as L } from '../ui-labels';
import { downloadBlob, fileSlug, readTextFile } from './download';

export function FileSection() {
  const [banner, setBanner] = useState('');
  const [failed, setFailed] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const loadSequence = useRef(0);
  useEffect(() => () => { loadSequence.current++; }, []);

  const open = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const seq = ++loadSequence.current;
    if (MAX_PATCH_JSON_BYTES < file.size) {
      setFailed(true);
      setBanner(L.fileTooLarge);
      return;
    }
    try {
      const raw = await readTextFile(file);
      if (seq !== loadSequence.current) return;
      const parsed = parsePatchJson(raw);
      if (!parsed.ok) {
        setFailed(true);
        setBanner(parsed.error.startsWith('Invalid JSON:') ? L.badFile : L.wrongFile);
        return;
      }
      usePatchStore.getState().loadDocument(parsed.doc);
      setFailed(false);
      setBanner(L.loaded(parsed.doc.meta.name));
    } catch {
      if (seq !== loadSequence.current) return;
      setFailed(true);
      setBanner(L.badFile);
    }
  };

  return <section className="export-section">
    <h3>{L.fileHead}</h3><p>{L.fileNote}</p>
    <div className="export-actions">
      <button type="button" className="btn" data-action="save-file" onClick={() => {
        const { doc } = usePatchStore.getState();
        downloadBlob(new Blob([serializePatchJson(doc)], { type: 'application/json' }), `${fileSlug(doc.meta.name)}.json`);
      }}>{L.saveFile}</button>
      <button type="button" className="btn" data-action="open-file" onClick={() => inputRef.current?.click()}>{L.openFile}</button>
      <input ref={inputRef} hidden type="file" accept=".json,application/json" aria-label={L.fileInput} onChange={(event) => { void open(event); }} />
    </div>
    {banner ? <p className={`modal-banner ${failed ? 'is-error' : ''}`} role={failed ? 'alert' : 'status'}>{banner}</p> : null}
  </section>;
}
