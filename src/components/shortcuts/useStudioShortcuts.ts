import { useEffect } from 'react';
import { hasOpenModal } from '../keyboard';
import { runStudioKey } from './run-studio-key';
import { resolveStudioKey } from './studio-keys';

/** 1-9, arrows, M, S, V, B, C and "?" anywhere in the studio, unless a dialog or a text box has the keys. */
export function useStudioShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || hasOpenModal()) return;
      const action = resolveStudioKey(event, event.target);
      if (action && runStudioKey(action)) event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
