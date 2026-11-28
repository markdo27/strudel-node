import { FOOTER_LABELS as L } from './ui-labels';

const STRUDEL_URL = 'https://strudel.cc';
const SOURCE_URL = 'https://github.com/markdo27/strudel-node';

/** AGPL notice: the sound engine is Strudel, so the source must stay one click away. */
export function StudioFooter() {
  return (
    <footer className="studio-footer">
      {L.poweredBy}{' '}
      <a href={STRUDEL_URL} target="_blank" rel="noreferrer noopener">
        {L.engine}
      </a>{' '}
      {L.license}{' '}
      <a href={SOURCE_URL} target="_blank" rel="noreferrer noopener">
        {L.source}
      </a>
    </footer>
  );
}

export default StudioFooter;
