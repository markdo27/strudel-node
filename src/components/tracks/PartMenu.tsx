import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { usePatchStore } from '../../store/usePatchStore';
import { useAnchoredPopover } from '../anchored-popover';
import { focusFirstMenuItem, moveMenuFocus, useCloseOnOutside } from './menu-keys';
import { TRACKS_LABELS as L } from './tracks-labels';

export interface PartMenuProps {
  stageId: string;
  label: string;
  index: number;
  count: number;
  /** New song order with this part moved one step earlier (-1) or later (1). */
  movedOrder: (step: -1 | 1) => string[];
  /** Told when the menu opens or closes, so the header can stay on top while it is open. */
  onOpenChange?: (open: boolean) => void;
}

interface PartAction {
  key: string;
  icon: string;
  text: string;
  title: string;
  disabled: boolean;
  run: () => void;
}

function partActions({ stageId, label, index, count, movedOrder }: PartMenuProps): PartAction[] {
  const store = usePatchStore.getState;
  const actions: PartAction[] = [
    {
      key: 'duplicate',
      icon: L.duplicate,
      text: L.duplicateItem,
      title: L.duplicateTitle(label),
      disabled: false,
      run: () => store().duplicateStage(stageId),
    },
    {
      key: 'earlier',
      icon: L.moveEarlier,
      text: L.moveEarlierItem,
      title: L.moveEarlierTitle(label),
      disabled: index === 0,
      run: () => store().reorderStages(movedOrder(-1)),
    },
    {
      key: 'later',
      icon: L.moveLater,
      text: L.moveLaterItem,
      title: L.moveLaterTitle(label),
      disabled: index === count - 1,
      run: () => store().reorderStages(movedOrder(1)),
    },
    {
      key: 'remove',
      icon: L.remove,
      text: L.removeItem,
      title: L.removeTitle(label),
      disabled: count <= 1,
      run: () => store().removeNodes([stageId]),
    },
  ];
  return actions;
}

/**
 * One small button on a part header that opens duplicate, move and remove. A single button keeps
 * even an 8-bar column wide enough to click its name and launch it.
 */
export function PartMenu(props: PartMenuProps) {
  const { label, onOpenChange } = props;
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const hostRef = useCloseOnOutside<HTMLSpanElement>(open, close);
  const menuStyle = useAnchoredPopover(open, buttonRef, menuRef);
  useEffect(() => {
    onOpenChange?.(open);
    if (open) focusFirstMenuItem(menuRef.current);
  }, [open, onOpenChange]);

  const closeAndReturn = () => {
    close();
    buttonRef.current?.focus();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (!open) return;
    if (event.key === 'Escape') {
      event.stopPropagation();
      closeAndReturn();
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      moveMenuFocus(menuRef.current, event.key === 'ArrowDown' ? 1 : -1);
    }
  };

  return (
    <span ref={hostRef} className={`track-stage-tools ${open ? 'open' : ''}`} onKeyDown={onKeyDown}>
      <button
        ref={buttonRef}
        type="button"
        className="track-icon track-stage-more"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={L.partMenu(label)}
        title={L.partMenu(label)}
        onClick={() => setOpen((value) => !value)}
      >
        {L.partMenuOpen}
      </button>
      {open ? (
        <div ref={menuRef} className="track-menu part-menu" role="menu" aria-label={L.partMenu(label)} style={menuStyle}>
          {partActions(props).map((action) => (
            <button
              key={action.key}
              type="button"
              role="menuitem"
              className={`track-menu-item part-menu-${action.key}`}
              title={action.title}
              disabled={action.disabled}
              onClick={() => {
                action.run();
                closeAndReturn();
              }}
            >
              <span className="part-menu-icon" aria-hidden="true">
                {action.icon}
              </span>
              <span className="track-menu-name">{action.text}</span>
            </button>
          ))}
        </div>
      ) : null}
    </span>
  );
}
