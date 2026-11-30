import { SmartGuidePill } from './SmartGuidePill';
import { FOOTER_LABELS as L } from './ui-labels';

const STRUDEL_URL = 'https://strudel.cc';
const SOURCE_URL = 'https://github.com/markdo27/strudel-node';
const LICENSE_URL = `${SOURCE_URL}/blob/main/LICENSE`;
const REACT_FLOW_URL = 'https://reactflow.dev';

const EXTERNAL = { target: '_blank', rel: 'noreferrer noopener' } as const;

/**
 * The 26px status line under every screen: the smart guide on one line at the left, and the
 * credits at the right. AGPL notice: the sound engine is Strudel, so the source must stay one
 * click away. It also carries the React Flow credit, so nothing floats over the canvas.
 */
export function StudioFooter() {
  return (
    <footer className="studio-footer status-line" aria-label={L.region}>
      <div className="status-guide">
        <SmartGuidePill shell />
      </div>
      <nav className="status-credits" aria-label={L.credits}>
        <a href={STRUDEL_URL} title={L.engineTitle} {...EXTERNAL}>
          {L.engine}
        </a>
        <span className="status-sep" aria-hidden="true">·</span>
        <a href={LICENSE_URL} title={L.licenseTitle} {...EXTERNAL}>
          {L.license}
        </a>
        <span className="status-sep" aria-hidden="true">·</span>
        <a href={SOURCE_URL} title={L.sourceTitle} {...EXTERNAL}>
          {L.source}
        </a>
        <span className="status-sep" aria-hidden="true">·</span>
        <a href={REACT_FLOW_URL} title={L.canvasTitle} {...EXTERNAL}>
          {L.canvasLibrary}
        </a>
      </nav>
    </footer>
  );
}

export default StudioFooter;
