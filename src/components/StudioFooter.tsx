const STRUDEL_URL = 'https://strudel.cc';
const SOURCE_URL = 'https://github.com/markdo27/strudel-node';

/** AGPL notice: the sound engine is Strudel, so the source must stay one click away. */
export function StudioFooter() {
  return (
    <footer className="studio-footer">
      Powered by{' '}
      <a href={STRUDEL_URL} target="_blank" rel="noreferrer noopener">
        Strudel
      </a>{' '}
      (AGPL-3.0) -{' '}
      <a href={SOURCE_URL} target="_blank" rel="noreferrer noopener">
        Source code
      </a>
    </footer>
  );
}

export default StudioFooter;
