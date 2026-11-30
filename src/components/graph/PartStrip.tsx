import { stageSpans } from '../../model/arrangement';
import { usePatchStore } from '../../store/usePatchStore';
import { partDisplayName } from '../display-names';
import { releaseFocusAfterPointerClick } from '../keyboard';
import { SOUND_BAR_LABELS as L } from '../sound-labels';
import { launchPart } from '../tracks/launch-part';
import { useTransportSnapshot } from '../visual-bus';
import { resolveFocusStageId } from './highlight';

/**
 * The SOUND screen has no stage cards, so this strip says which part of the song the lit cards
 * belong to and lets you hear another part. Arranging happens on TRACKS (the TRACKS tab).
 */
export function PartStrip() {
  const doc = usePatchStore((s) => s.doc);
  const snapshot = useTransportSnapshot();
  const focusStageId = resolveFocusStageId(snapshot.playing, snapshot.currentStageId, doc.transport.activeStageId);
  const { spans } = stageSpans(doc);

  return (
    <div className="part-strip" role="group" aria-label={L.partRegion}>
      <span className="part-strip-label">{L.part}</span>
      {spans.map((span) => {
        const on = span.id === focusStageId;
        const name = partDisplayName(span.label);
        const className = [
          'part-chip',
          on ? 'on' : '',
          on && snapshot.playing ? 'playing' : '',
          span.id === snapshot.pendingStageId ? 'queued' : '',
        ]
          .filter(Boolean)
          .join(' ');
        return (
          <button
            key={span.id}
            type="button"
            className={className}
            aria-pressed={on}
            title={L.partTitle(name)}
            onClick={(event) => {
              launchPart(span.id);
              releaseFocusAfterPointerClick(event);
            }}
          >
            {name}
          </button>
        );
      })}
    </div>
  );
}
