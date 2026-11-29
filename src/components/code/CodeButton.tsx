import { useCodePanel } from '../../store/code-panel';
import { releaseFocusAfterPointerClick } from '../keyboard';
import { CODE_LABELS as L } from './code-labels';
import { useCodeOverrides } from './code-override-hooks';

/** Top-bar toggle for the CODE panel. A star marks a song where custom code plays. */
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
      {custom ? L.buttonCustom : L.button}
    </button>
  );
}
