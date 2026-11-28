import '@xyflow/react/dist/style.css';
import './styles/theme.css';
import './styles/transport.css';
import './styles/canvas.css';
import './styles/node-cards.css';
import './styles/stage-cards.css';
import './styles/overlays.css';
import { useEffect, type ReactNode } from 'react';
import { liveEngine } from './audio/live-engine';
import { CanvasStage } from './components/CanvasStage';
import { DesktopNotice } from './components/DesktopNotice';
import { isLayoutOnlyChange } from './components/graph/highlight';
import { isEditableTarget, isSpaceKey, resolveShortcut } from './components/keyboard';
import { togglePlayback } from './components/playback';
import { ToastBanner } from './components/ToastBanner';
import { TransportBar } from './components/TransportBar';
import { publishFrame } from './components/visual-bus';
import { usePatchStore } from './store/usePatchStore';

const ENGINE_ERROR_TOAST = 'The audio engine hit a problem and kept going. Details are in the browser console.';
/** At most one engine-problem toast in this window, so a repeating error does not flood the screen. */
const ENGINE_ERROR_TOAST_INTERVAL_MS = 8000;

/** Audio frames -> visual bus, engine errors -> console + toast, sound-relevant edits -> engine. */
function useEngineBridge(): void {
  useEffect(() => {
    let lastErrorToastAt = Number.NEGATIVE_INFINITY;
    const unsubscribeFrames = liveEngine.subscribeVisualFrame(publishFrame);
    const unsubscribeErrors = liveEngine.subscribeError((message) => {
      console.error('[strudel-node] engine error', message);
      const now = Date.now();
      if (now - lastErrorToastAt < ENGINE_ERROR_TOAST_INTERVAL_MS) return;
      lastErrorToastAt = now;
      usePatchStore.getState().showToast('error', ENGINE_ERROR_TOAST);
    });
    const unsubscribeStore = usePatchStore.subscribe((state, previous) => {
      if (state.doc === previous.doc || isLayoutOnlyChange(previous.doc, state.doc)) return;
      liveEngine.syncDocument(state.doc);
    });
    return () => {
      unsubscribeFrames();
      unsubscribeErrors();
      unsubscribeStore();
    };
  }, []);
}

/** Space plays/stops, Ctrl/Cmd+Z undoes, Ctrl/Cmd+Shift+Z redoes. Never while typing in a control. */
function useGlobalShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target)) return;
      const action = resolveShortcut(event);
      if (isSpaceKey(event) && !event.ctrlKey && !event.metaKey && !event.altKey) {
        // Also stops a focused button from treating Space as a click.
        event.preventDefault();
        if (action === 'togglePlay') void togglePlayback();
        return;
      }
      if (action === 'undo') {
        event.preventDefault();
        usePatchStore.getState().undo();
      } else if (action === 'redo') {
        event.preventDefault();
        usePatchStore.getState().redo();
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (!isEditableTarget(event.target) && isSpaceKey(event)) event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);
}

interface AppProps {
  /** Slot for transport actions added by later tasks (preset drawer toggle, export). */
  transportActions?: ReactNode;
}

export function App({ transportActions }: AppProps = {}) {
  useEngineBridge();
  useGlobalShortcuts();
  return (
    <div className="app">
      <TransportBar actions={transportActions} />
      <div className="workspace">
        {/* Task 9: the preset drawer and smart guide pill mount here, beside the canvas. */}
        <CanvasStage />
      </div>
      <ToastBanner />
      <DesktopNotice />
    </div>
  );
}

export default App;
