import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { isOfflineSessionBusy, subscribeOfflineSession } from '../../audio/audio-session';
import type { AbletonExporter, ExportProgress } from '../../export/types';
import { usePatchStore } from '../../store/usePatchStore';
import { EXPORT_LABELS as L } from '../ui-labels';
import { downloadBlob } from './download';

export function AbletonSection({ exporter }: { exporter?: AbletonExporter }) {
  const [bakeSidechain, setBakeSidechain] = useState(true);
  const [includeMasterMix, setIncludeMasterMix] = useState(true);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const sessionBusy = useSyncExternalStore(subscribeOfflineSession, isOfflineSessionBusy, isOfflineSessionBusy);
  const runRef = useRef<AbortController | null>(null);
  useEffect(() => () => { runRef.current?.abort(); runRef.current = null; }, []);

  const cancel = () => {
    runRef.current?.abort();
    runRef.current = null;
    setProgress(null);
    setMessage(L.cancelled);
  };
  const run = async () => {
    if (!exporter || runRef.current || isOfflineSessionBusy()) return;
    const controller = new AbortController();
    runRef.current = controller;
    setProgress({ step: 'prepare', ratio: 0 });
    setMessage(''); setError('');
    try {
      const result = await exporter(usePatchStore.getState().doc, {
        bakeSidechain, includeMasterMix, signal: controller.signal,
        onProgress: (value) => { if (runRef.current === controller && !controller.signal.aborted) setProgress(value); },
      });
      if (runRef.current !== controller || controller.signal.aborted) return;
      downloadBlob(result.blob, result.filename);
      setMessage(L.done(result.filename));
    } catch (caught) {
      if (runRef.current !== controller || controller.signal.aborted) return;
      setError(`${L.failed} ${caught instanceof Error ? caught.message : String(caught)}`);
    } finally {
      if (runRef.current === controller) { runRef.current = null; setProgress(null); }
    }
  };
  const percent = progress ? Math.round(Math.min(1, Math.max(0, progress.ratio)) * 100) : 0;
  return <section className="export-section ableton-section">
    <h3>{L.abletonHead}</h3><p>{L.abletonNote}</p><p className="modal-note">{L.abletonPause}</p>
    <div className="export-options">
      <label><input name="bakeSidechain" type="checkbox" checked={bakeSidechain} disabled={progress !== null || sessionBusy} onChange={(e) => setBakeSidechain(e.target.checked)} />{L.bakeSidechain}</label>
      <label><input name="includeMasterMix" type="checkbox" checked={includeMasterMix} disabled={progress !== null || sessionBusy} onChange={(e) => setIncludeMasterMix(e.target.checked)} />{L.includeMaster}</label>
    </div>
    <div className="export-actions">
      <button type="button" className="btn accent" data-action="export-zip" disabled={!exporter || progress !== null || sessionBusy} onClick={() => { void run(); }}>{exporter ? L.exportZip : L.notYet}</button>
      {progress ? <button type="button" className="btn" data-action="cancel-export" onClick={cancel}>{L.cancel}</button> : null}
    </div>
    {progress ? <div className="export-progress-wrap" aria-live="polite">
      <div className="export-progress-text"><span>{L.steps[progress.step]}{progress.detail ? `: ${progress.detail}` : ''}</span><span>{L.percent(percent)}</span></div>
      <div className="export-progress" role="progressbar" aria-label={L.progress} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><span style={{ width: `${percent}%` }} /></div>
    </div> : null}
    {message ? <p className="modal-banner" role="status">{message}</p> : null}
    {error ? <p className="export-error modal-banner is-error" role="alert">{error}</p> : null}
  </section>;
}
