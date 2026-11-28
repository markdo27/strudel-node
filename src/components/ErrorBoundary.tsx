import { Component, type ErrorInfo, type ReactNode } from 'react';
import { serializePatchJson } from '../store/persistence';
import { usePatchStore } from '../store/usePatchStore';
import { downloadBlob, fileSlug } from './export/download';
import { CRASH_LABELS as L } from './ui-labels';

interface ErrorBoundaryProps {
  children: ReactNode;
  /** Reloads the page; the saved set comes back on boot. Swappable in tests. */
  onReload?: () => void;
}

interface ErrorBoundaryState {
  failed: boolean;
}

/** Saves the set in the store right now as a .json file, so a crash never loses the work. */
export function downloadCurrentSet(): void {
  const doc = usePatchStore.getState().doc;
  const blob = new Blob([serializePatchJson(doc)], { type: 'application/json' });
  downloadBlob(blob, `${fileSlug(doc.meta.name)}.json`);
}

function reloadPage(): void {
  window.location.reload();
}

/** Catches a crash anywhere in the studio and offers a way back without losing the set. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { failed: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[strudel-node] the studio crashed', error, info.componentStack);
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    const reload = this.props.onReload ?? reloadPage;
    return (
      <div className="crash-screen" role="alert">
        <div className="crash-card">
          <h1 className="crash-title">{L.title}</h1>
          <p className="crash-body">{L.body}</p>
          <div className="crash-actions">
            <button type="button" className="btn accent" onClick={reload}>
              {L.reload}
            </button>
            <button type="button" className="btn" onClick={downloadCurrentSet}>
              {L.download}
            </button>
          </div>
        </div>
      </div>
    );
  }
}
