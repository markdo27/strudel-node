import '@xyflow/react/dist/style.css';
import './styles/theme.css';
import './styles/transport.css';
import './styles/canvas.css';
import './styles/node-cards.css';
import './styles/stage-cards.css';
import './styles/overlays.css';
import './styles/presets.css';
import './styles/export.css';
import './styles/onboarding.css';
import './styles/tracks.css';
import './styles/tracks-live.css';
import './styles/layout.css';
import './styles/status-line.css';
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { liveEngine, preloadAudioModules } from './audio/live-engine';
import { CanvasStage } from './components/CanvasStage';
import { useDropStaleOverrides } from './components/code/code-override-hooks';
import { CODE_LABELS } from './components/code/code-labels';
import { DesktopNotice } from './components/DesktopNotice';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PresetDrawer } from './components/PresetDrawer';
import { useRecordingSnapshot } from './components/export/recording-store';
import { isLayoutOnlyChange } from './components/graph/highlight';
import { hasOpenModal, isEditableTarget, isSpaceKey, resolveShortcut, shouldToggleOnSpace } from './components/keyboard';
import { togglePlayback } from './components/playback';
import { ShortcutsOverlay } from './components/shortcuts/ShortcutsOverlay';
import { SplitView } from './components/layout/SplitView';
import { useStudioShortcuts } from './components/shortcuts/useStudioShortcuts';
import { ToastBanner } from './components/ToastBanner';
import { GuideTour } from './components/tour/GuideTour';
import { GuideSuppressProvider } from './components/SmartGuidePill';
import { StudioFooter } from './components/StudioFooter';
import { TransportBar } from './components/TransportBar';
import { TracksScreen } from './components/tracks/TracksScreen';
import { publishFrame } from './components/visual-bus';
import { EXPORT_LABELS } from './components/ui-labels';
import type { AbletonExporter } from './export/types';
import { useCodePanel } from './store/code-panel';
import { usePatchStore } from './store/usePatchStore';
import { useViewStore, type StudioView as StudioViewId } from './store/view';

/** The export window and its export code load the first time EXPORT is opened. */
const ExportModal = lazy(() => import('./components/ExportModal'));
/** The CODE panel (editor, highlighter, Strudel link) loads the first time it opens. */
const CodePanel = lazy(() => import('./components/code/CodePanel'));
const lazyAbletonExporter: AbletonExporter = (doc, options) =>
  import('./export/ableton-export').then((module) => module.exportAbletonProjectZip(doc, options));

const ENGINE_ERROR_TOAST = 'The audio engine hit a problem and kept going. Details are in the browser console.';
/** At most one engine-problem toast in this window, so a repeating error does not flood the screen. */
const ENGINE_ERROR_TOAST_INTERVAL_MS = 8000;

/** Give the browser this long to find idle time before the sound modules load anyway. */
const PRELOAD_IDLE_TIMEOUT_MS = 2000;
/** Browsers without requestIdleCallback (Safari) wait this long after mount instead. */
const PRELOAD_FALLBACK_DELAY_MS = 600;

/** Fetch the sound modules while the page is idle so the first Play is quick. Never opens audio. */
function usePreloadAudioModules(): void {
  useEffect(() => {
    const run = () => {
      void preloadAudioModules();
    };
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(run, { timeout: PRELOAD_IDLE_TIMEOUT_MS });
      return () => window.cancelIdleCallback(id);
    }
    const timer = window.setTimeout(run, PRELOAD_FALLBACK_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, []);
}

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

function isPlainSpace(event: KeyboardEvent): boolean {
  return isSpaceKey(event) && !event.ctrlKey && !event.metaKey && !event.altKey;
}

/**
 * Space plays/stops from the canvas, Ctrl/Cmd+Z undoes, Ctrl/Cmd+Shift+Z redoes.
 * A focused button, link, step cell or dialog keeps its own Space; typing is never hijacked.
 */
function useGlobalShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isPlainSpace(event)) {
        if (!shouldToggleOnSpace(event.target)) return;
        // Space on the canvas would otherwise scroll the page.
        event.preventDefault();
        if (resolveShortcut(event) === 'togglePlay') void togglePlayback();
        return;
      }
      if (hasOpenModal() || isEditableTarget(event.target)) return;
      const action = resolveShortcut(event);
      if (action === 'undo') {
        event.preventDefault();
        usePatchStore.getState().undo();
      } else if (action === 'redo') {
        event.preventDefault();
        usePatchStore.getState().redo();
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (isPlainSpace(event) && shouldToggleOnSpace(event.target)) event.preventDefault();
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

function ViewContent({ view }: { view: StudioViewId }) {
  if (view === 'split') return <SplitView />;
  return view === 'tracks' ? <TracksScreen /> : <CanvasStage />;
}

/** TRACKS (the song grid), SPLIT (both) or SOUND (the card canvas). The guide sits in the status line. */
function StudioView() {
  const view = useViewStore((s) => s.view);
  return (
    <div
      className={`canvas-workspace view-${view}`}
      id="studio-view"
      role="tabpanel"
      aria-labelledby={`view-tab-${view}`}
    >
      {/* The guide shows once, in the status line; the screens show their own hint instead. */}
      <GuideSuppressProvider>
        <ViewContent view={view} />
      </GuideSuppressProvider>
    </div>
  );
}

/** The CODE panel docks under whichever screen is showing. */
function CodeDock() {
  const open = useCodePanel((s) => s.open);
  if (!open) return null;
  return (
    <div className="code-dock" id="code-panel">
      <Suspense fallback={<div className="code-panel code-panel-loading" role="status">{CODE_LABELS.loading}</div>}>
        <CodePanel />
      </Suspense>
    </div>
  );
}

function Studio({ transportActions }: AppProps) {
  const [exportOpen, setExportOpen] = useState(false);
  const { recording } = useRecordingSnapshot();
  useEngineBridge();
  useGlobalShortcuts();
  useStudioShortcuts();
  useDropStaleOverrides();
  usePreloadAudioModules();
  return (
    <div className="app">
      <TransportBar actions={<>{transportActions}<button type="button" className={`btn export-btn ${recording ? 'is-recording' : ''}`} title={EXPORT_LABELS.openTitle} onClick={() => setExportOpen(true)}>{recording ? EXPORT_LABELS.openRecording : EXPORT_LABELS.open}</button></>} />
      <div className="workspace">
        <PresetDrawer />
        <div className="studio-main">
          <StudioView />
          <CodeDock />
          <StudioFooter />
        </div>
      </div>
      {exportOpen ? (
        <Suspense fallback={null}>
          <ExportModal onClose={() => setExportOpen(false)} exporter={lazyAbletonExporter} />
        </Suspense>
      ) : null}
      <ToastBanner />
      <ShortcutsOverlay />
      <GuideTour />
      <DesktopNotice />
    </div>
  );
}

/** The studio inside a crash guard: a render error shows a way back instead of a blank page. */
export function App({ transportActions }: AppProps = {}) {
  return (
    <ErrorBoundary>
      <Studio transportActions={transportActions} />
    </ErrorBoundary>
  );
}

export default App;
