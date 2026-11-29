import { FOOTER_LABELS as L } from './ui-labels';

const STRUDEL_URL = 'https://strudel.cc';
const SOURCE_URL = 'https://github.com/markdo27/strudel-node';
const REACT_FLOW_URL = 'https://reactflow.dev';

/**
 * A slim line under every screen. AGPL notice: the sound engine is Strudel, so the source must
 * stay one click away. It also carries the React Flow credit, so nothing floats over the canvas.
 */
export function StudioFooter() {
  return (
    <footer className="studio-footer">
      <span className="studio-footer-credit">
        {L.poweredBy}{' '}
        <a href={STRUDEL_URL} target="_blank" rel="noreferrer noopener">
          {L.engine}
        </a>{' '}
        {L.license}{' '}
        <a href={SOURCE_URL} target="_blank" rel="noreferrer noopener">
          {L.source}
        </a>
      </span>
      <span className="studio-footer-credit">
        {L.canvasBy}{' '}
        <a href={REACT_FLOW_URL} target="_blank" rel="noreferrer noopener">
          {L.canvasLibrary}
        </a>
      </span>
    </footer>
  );
}

export default StudioFooter;
