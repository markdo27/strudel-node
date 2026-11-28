import { liveEngine } from '../../audio/live-engine';
import { stageSpans } from '../../model/arrangement';
import { usePatchStore } from '../../store/usePatchStore';
import { useViewStore } from '../../store/view';
import { releaseFocusAfterPointerClick } from '../keyboard';
import { PART_STRIP_LABELS } from '../tracks/tracks-labels';
import { useTransportSnapshot } from '../visual-bus';
import { resolveFocusStageId } from './highlight';

/**
 * The SOUND screen has no stage cards, so this strip says which part of the song the lit cards
 * belong to and lets you hear another part. Arranging happens on TRACKS.
 */
export function PartStrip() {
  const doc = usePatchStore((s) => s.doc);
  const snapshot = useTransportSnapshot();
  const focusStageId = resolveFocusStageId(snapshot.playing, snapshot.currentStageId, doc.transport.activeStageId);
  const { spans } = stageSpans(doc);

  return (
    <div className="part-strip" role="group" aria-label={PART_STRIP_LABELS.region}>
      <span className="part-strip-label">{PART_STRIP_LABELS.hearing}</span>
      {spans.map((span) => (
        <button
          key={span.id}
          type="button"
          className={['part-chip', span.id === focusStageId ? 'on' : '', span.id === snapshot.pendingStageId ? 'queued' : '']
            .filter(Boolean)
            .join(' ')}
          aria-pressed={span.id === focusStageId}
          title={PART_STRIP_LABELS.partTitle(span.label)}
          onClick={(event) => {
            usePatchStore.getState().setActiveStage(span.id);
            if (liveEngine.isPlaying()) liveEngine.queueStage(span.id);
            releaseFocusAfterPointerClick(event);
          }}
        >
          {span.label}
        </button>
      ))}
      <button
        type="button"
        className="btn part-strip-arrange"
        title={PART_STRIP_LABELS.arrangeTitle}
        onClick={() => useViewStore.getState().setView('tracks')}
      >
        {PART_STRIP_LABELS.arrange}
      </button>
    </div>
  );
}
