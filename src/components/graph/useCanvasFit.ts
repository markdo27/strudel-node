import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { useNodesInitialized } from '@xyflow/react';
import { useViewStore } from '../../store/view';
import { useReadableFit } from './readable-fit';

export const FIT_VIEW_DURATION_MS = 220;

/** No framing waiting for the cards to be measured. */
const NONE = -1;

/**
 * A fit that waits for the cards: when they are not measured yet (first open, a new set just
 * loaded), it runs as soon as they are.
 */
function useDeferredFit(): (duration: number) => void {
  const fit = useReadableFit();
  const ready = useNodesInitialized();
  const pending = useRef(NONE);
  // Layout effect: the frame is set before the paint, so the cards never jump.
  useLayoutEffect(() => {
    if (!ready || pending.current === NONE) return;
    if (fit(pending.current)) pending.current = NONE;
  }, [ready, fit]);
  return useCallback(
    (duration: number) => {
      pending.current = fit(duration) ? NONE : duration;
    },
    [fit],
  );
}

/** Frame the cards when the canvas opens, unless TRACKS asked to open it on one card. */
function useInitialFit(request: (duration: number) => void): void {
  // Read during the first render, before the focus request is handled and cleared.
  const openedOnCard = useRef(useViewStore.getState().focusNodeId !== null);
  useLayoutEffect(() => {
    if (!openedOnCard.current) request(0);
  }, [request]);
}

/** Fit when asked: entering SPLIT, moving its divider, or the CODE panel resizing the canvas. */
function useFitOnRequest(request: (duration: number) => void): void {
  const fitRequest = useViewStore((s) => s.fitRequest);
  const firstRequest = useRef(fitRequest);
  useEffect(() => {
    if (fitRequest === firstRequest.current) return;
    request(FIT_VIEW_DURATION_MS);
  }, [request, fitRequest]);
}

/** Re-frame whenever a different set is loaded. */
function useRefitOnRigChange(request: (duration: number) => void, rigName: string): void {
  const firstName = useRef(rigName);
  useEffect(() => {
    if (rigName === firstName.current) return;
    firstName.current = rigName;
    request(FIT_VIEW_DURATION_MS);
  }, [request, rigName]);
}

/**
 * Every automatic framing of the SOUND canvas, at a readable zoom (see readable-fit.ts). Returns
 * the same framing for the FIT VIEW button.
 */
export function useCanvasFit(rigName: string): (duration: number) => void {
  const request = useDeferredFit();
  useInitialFit(request);
  useFitOnRequest(request);
  useRefitOnRigChange(request, rigName);
  return request;
}
