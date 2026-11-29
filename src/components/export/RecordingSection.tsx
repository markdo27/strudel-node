import { usePatchStore } from '../../store/usePatchStore';
import { togglePlayback } from '../playback';
import { EXPORT_LABELS as L } from '../ui-labels';
import { useTransportSnapshot } from '../visual-bus';
import { downloadBlob, fileSlug } from './download';
import { formatTime, startRecording, stopRecording, useRecordingSnapshot } from './recording-store';

export function RecordingSection() {
  const { playing, starting } = useTransportSnapshot();
  const state = useRecordingSnapshot();
  return <section className="export-section">
    <h3>{L.recordHead}</h3><p>{L.recordNote}</p>
    <div className="export-actions">
      {state.recording ? <>
        <span className="recording-status" role="status">{L.recordingNow} · {formatTime(state.elapsedSeconds)}</span>
        <button type="button" className="btn active" data-action="stop-record" onClick={stopRecording}>{L.stopRecord}</button>
      </> : <>{!playing ? <button type="button" className="btn accent" data-action="play-for-record" title={L.playForRecordTitle} disabled={starting} onClick={() => { void togglePlayback(); }}>{L.playForRecord}</button> : null}
      <button type="button" className="btn" data-action="record" title={L.recordTitle} disabled={!playing} onClick={startRecording}>{L.record}</button></>}
      {state.take ? <button type="button" className="btn" data-action="download-wav" onClick={() => {
        if (!state.take) return;
        const { meta } = usePatchStore.getState().doc;
        downloadBlob(state.take, `${fileSlug(meta.name)}_take_${meta.bpm}bpm.wav`);
      }}>{L.downloadWav}</button> : null}
    </div>
    {!playing && !state.recording ? <p className="modal-note">{L.pressPlay}</p> : null}
    {state.take && !state.recording ? <p className="modal-banner" role="status">{L.take(formatTime(state.takeSeconds))}</p> : null}
    {state.error ? <p className="modal-banner is-error" role="alert">{state.error}</p> : null}
  </section>;
}
