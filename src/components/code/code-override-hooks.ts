import { useEffect, useSyncExternalStore } from 'react';
import { codeOverrides, type CodeOverrides } from '../../audio/code-override';
import { usePatchStore } from '../../store/usePatchStore';

/** Every part that plays custom code right now (re-renders when that changes). */
export function useCodeOverrides(): CodeOverrides {
  return useSyncExternalStore(codeOverrides.subscribe, codeOverrides.all, codeOverrides.all);
}

/**
 * Custom code belongs to the song it was written for: loading another set or a file drops it,
 * and so does deleting the part it plays in.
 */
export function useDropStaleOverrides(): void {
  useEffect(
    () =>
      usePatchStore.subscribe((state, previous) => {
        if (state.documentLoads !== previous.documentLoads) {
          codeOverrides.clearAll();
          return;
        }
        if (state.doc === previous.doc || codeOverrides.all().size === 0) return;
        const stageIds = new Set(state.doc.nodes.filter((node) => node.kind === 'stage').map((node) => node.id));
        [...codeOverrides.all().keys()].filter((id) => !stageIds.has(id)).forEach((id) => codeOverrides.clear(id));
      }),
    [],
  );
}
