import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { hasOtherOpenModal, releaseFocusAfterPointerClick } from '../keyboard';
import { TOUR_LABELS as T } from '../onboarding-labels';
import { isTourDone, placeTourCard, TOUR_STEPS, useTourStore, type Rect } from './tour-model';

const RING_PAD = 6;
const MEASURE_EVERY_MS = 300;
const OFFSCREEN = { left: -9999, top: -9999 };

function anchorRect(selector: string): Rect | null {
  const element = document.querySelector(selector);
  if (!element) return null;
  const r = element.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return null;
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

function sameRect(a: Rect | null, b: Rect | null): boolean {
  if (!a || !b) return a === b;
  return (
    Math.round(a.left) === Math.round(b.left) &&
    Math.round(a.top) === Math.round(b.top) &&
    Math.round(a.width) === Math.round(b.width) &&
    Math.round(a.height) === Math.round(b.height)
  );
}

/** Follows the step's anchor as the window resizes or the canvas moves. */
function useAnchorLayout(selector: string, cardRef: React.RefObject<HTMLDivElement | null>) {
  const [anchor, setAnchor] = useState<Rect | null>(null);
  const [position, setPosition] = useState(OFFSCREEN);

  useLayoutEffect(() => {
    const measure = () => {
      const rect = anchorRect(selector);
      setAnchor((prev) => (sameRect(prev, rect) ? prev : rect));
      const card = cardRef.current;
      if (!card) return;
      const next = placeTourCard(
        rect,
        { width: card.offsetWidth, height: card.offsetHeight },
        { width: window.innerWidth, height: window.innerHeight },
      );
      setPosition((prev) => (prev.left === next.left && prev.top === next.top ? prev : next));
    };
    measure();
    const timer = window.setInterval(measure, MEASURE_EVERY_MS);
    window.addEventListener('resize', measure);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('resize', measure);
    };
  }, [selector, cardRef]);

  return { anchor, position };
}

/** Keeps Tab inside the card, so keyboard focus never wanders behind the overlay. */
function trapTab(event: KeyboardEvent, card: HTMLElement): void {
  const buttons = Array.from(card.querySelectorAll<HTMLButtonElement>('button:not([disabled])'));
  if (buttons.length === 0) return;
  const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
  const step = event.shiftKey ? -1 : 1;
  const next = at === -1 ? 0 : (at + step + buttons.length) % buttons.length;
  event.preventDefault();
  buttons[next].focus();
}

function useTourKeys(
  dialogRef: React.RefObject<HTMLDivElement | null>,
  cardRef: React.RefObject<HTMLDivElement | null>,
): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Another dialog on top (export, narrow screen notice) keeps its own keys.
      if (hasOtherOpenModal(dialogRef.current)) return;
      if (event.key === 'Tab' && cardRef.current) {
        trapTab(event, cardRef.current);
        event.stopPropagation();
        return;
      }
      const tour = useTourStore.getState();
      if (event.key === 'Escape') tour.finish();
      else if (event.key === 'ArrowRight') tour.next();
      else if (event.key === 'ArrowLeft') tour.back();
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [dialogRef, cardRef]);
}

/** Puts focus back where it was (usually the ? GUIDE button) once the tour closes. */
function useRestoreFocus(): void {
  useEffect(() => {
    const before = document.activeElement;
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, []);
}

function TourOverlay({ index }: { index: number }) {
  const step = TOUR_STEPS[index];
  const last = index === TOUR_STEPS.length - 1;
  const dialogRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const { anchor, position } = useAnchorLayout(step.anchor, cardRef);
  useTourKeys(dialogRef, cardRef);
  useRestoreFocus();
  useEffect(() => nextRef.current?.focus(), [index]);

  const tour = useTourStore.getState();
  return (
    <div ref={dialogRef} className="guide-tour" role="dialog" aria-modal="true" aria-label={T.region}>
      {anchor ? (
        <div
          className="guide-tour-ring"
          style={{
            left: anchor.left - RING_PAD,
            top: anchor.top - RING_PAD,
            width: anchor.width + RING_PAD * 2,
            height: anchor.height + RING_PAD * 2,
          }}
        />
      ) : (
        <div className="guide-tour-backdrop" />
      )}
      <div ref={cardRef} className="guide-tour-card" style={position}>
        <div className="guide-tour-head">
          <span className="guide-tour-step">{T.step(index + 1, TOUR_STEPS.length)}</span>
          <button type="button" className="guide-tour-skip" title={T.skipTitle} onClick={() => tour.finish()}>
            {T.skip}
          </button>
        </div>
        <h2 className="guide-tour-title">{step.text.title}</h2>
        <p className="guide-tour-body">{step.text.body}</p>
        <div className="guide-tour-actions">
          <button
            type="button"
            className="btn"
            disabled={index === 0}
            onClick={(event) => {
              tour.back();
              releaseFocusAfterPointerClick(event);
            }}
          >
            {T.back}
          </button>
          <button
            ref={nextRef}
            type="button"
            className="btn accent"
            onClick={(event) => {
              tour.next();
              releaseFocusAfterPointerClick(event);
            }}
          >
            {last ? T.done : T.next}
          </button>
        </div>
      </div>
    </div>
  );
}

/** First-run walkthrough: what to drag, where to wire it, how to play. Opens once by itself. */
export function GuideTour() {
  const open = useTourStore((s) => s.open);
  const index = useTourStore((s) => s.index);
  useEffect(() => {
    // Not on top of another dialog (the narrow screen notice); ? GUIDE opens it later.
    if (!isTourDone() && !hasOtherOpenModal(null)) useTourStore.getState().start();
  }, []);
  if (!open) return null;
  return <TourOverlay index={index} />;
}
