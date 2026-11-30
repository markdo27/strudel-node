import { useCodePanel } from '../../store/code-panel';
import { releaseFocusAfterPointerClick } from '../keyboard';
import { CODE_LABELS as L } from './code-labels';
import { useCodeOverrides } from './code-override-hooks';

/** Top-bar toggle for the CODE panel. A dot (the star in the text) marks a song where custom code plays. */
export function CodeButton() {
  const open = useCodePanel((s) => s.open);
  const custom = useCodeOverrides().size > 0;
  return (
    <button
      type="button"
      className={`btn code-toggle ${open ? 'active' : ''} ${custom ? 'has-custom' : ''}`.trim()}
      aria-pressed={open}
      aria-controls="code-panel"
      title={custom ? L.buttonCustomTitle : L.buttonTitle}
      data-action="toggle-code"
      onClick={(event) => {
        useCodePanel.getState().toggle();
        releaseFocusAfterPointerClick(event);
      }}
    >
      {L.button}
      {/* The star stays in the text ("CODE *") for screen readers and tests; it draws as a dot. */}
      {custom ? <span className="code-custom-dot">{L.buttonCustom.slice(L.button.length)}</span> : null}
    </button>
  );
}
