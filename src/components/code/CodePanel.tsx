import '../../styles/code-panel.css';
import { useEffect, useMemo, useState } from 'react';
import { usePatchStore } from '../../store/usePatchStore';
import { useCodePanel } from '../../store/code-panel';
import { requestCanvasFitAfterLayout } from '../../store/view';
import { resolveFocusStageId } from '../graph/highlight';
import { useTransportSnapshot } from '../visual-bus';
import { CODE_LABELS as L } from './code-labels';
import { useCodeOverrides } from './code-override-hooks';
import { partCode, partTabs, songCode, targetStageId, type CodeTarget, type PartTab } from './code-sources';
import { CodeActions, CustomCodeBar, EditActions } from './CodeToolbar';
import { CodeEditor } from './CodeEditor';
import { CodeHighlight } from './CodeView';
import { PanelResizeHandle } from './PanelResizeHandle';
import { runCustomCode } from './run-custom-code';

interface Editing {
  stageId: string;
  draft: string;
}

function sameTarget(a: CodeTarget, b: CodeTarget): boolean {
  if (a.kind !== b.kind) return false;
  return a.kind !== 'part' || (b.kind === 'part' && a.stageId === b.stageId);
}

interface TabsProps {
  target: CodeTarget;
  focusLabel: string;
  tabs: PartTab[];
  onPick: (target: CodeTarget) => void;
}

function CodeTabs({ target, focusLabel, tabs, onPick }: TabsProps) {
  const all: { target: CodeTarget; label: string; title: string; key: string }[] = [
    { target: { kind: 'follow' }, label: L.follow(focusLabel), title: L.followTitle, key: 'follow' },
    ...tabs.map((tab) => ({ target: { kind: 'part', stageId: tab.id } as CodeTarget, label: tab.label, title: tab.label, key: tab.id })),
    { target: { kind: 'song' }, label: L.song, title: L.songTitle, key: 'song' },
  ];
  return (
    <div className="code-tabs" role="tablist" aria-label={L.tabs}>
      {all.map((tab) => (
        <button
          key={tab.key}
          type="button"
          role="tab"
          className="code-tab"
          aria-selected={sameTarget(tab.target, target)}
          title={tab.title}
          onClick={() => onPick(tab.target)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

/** Which code the panel shows and what plays: custom code wins over the nodes for its part. */
function usePanelCode(target: CodeTarget) {
  const doc = usePatchStore((s) => s.doc);
  const snapshot = useTransportSnapshot();
  const overrides = useCodeOverrides();
  const focusStageId = resolveFocusStageId(snapshot.playing, snapshot.currentStageId, doc.transport.activeStageId);
  const tabs = useMemo(() => partTabs(doc), [doc]);
  const stageId = targetStageId(target, focusStageId);
  const nodeCode = useMemo(() => (stageId ? partCode(doc, stageId) : songCode(doc)), [doc, stageId]);
  const custom = stageId ? overrides.get(stageId) : undefined;
  const labelOf = (id: string | null) => tabs.find((tab) => tab.id === id)?.label ?? '';
  return { doc, tabs, stageId, custom, playing: snapshot.playing, code: custom ?? nodeCode, focusLabel: labelOf(focusStageId), label: labelOf(stageId) };
}

/** CODE: the Strudel code of the part you hear (or any part, or the whole song), editable per part. */
export function CodePanel() {
  const height = useCodePanel((s) => s.height);
  const [target, setTarget] = useState<CodeTarget>({ kind: 'follow' });
  const [editing, setEditing] = useState<Editing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const view = usePanelCode(target);
  const isEditing = editing !== null && editing.stageId === view.stageId;
  // The canvas loses (and later gets back) the panel's height: keep every card in view.
  useEffect(() => {
    requestCanvasFitAfterLayout();
    return requestCanvasFitAfterLayout;
  }, []);

  const pick = (next: CodeTarget) => {
    setTarget(next);
    setEditing(null);
    setError(null);
  };
  const startEdit = () => {
    if (!view.stageId) return;
    // Editing pins the part, so the code under your cursor never swaps when the song moves on.
    setTarget({ kind: 'part', stageId: view.stageId });
    setEditing({ stageId: view.stageId, draft: view.code });
    setError(null);
  };
  const run = () => {
    if (!editing || busy) return;
    setBusy(true);
    void runCustomCode(editing.stageId, editing.draft)
      .then((result) => setError(result.ok ? null : `${L.errorPrefix}${result.error}`))
      .catch((err: unknown) => setError(`${L.errorPrefix}${err instanceof Error ? err.message : String(err)}`))
      .finally(() => setBusy(false));
  };

  return (
    <section className="code-panel" style={{ height }} aria-label={L.region}>
      <PanelResizeHandle />
      <header className="code-head">
        <CodeTabs target={target} focusLabel={view.focusLabel} tabs={view.tabs} onPick={pick} />
        {isEditing ? (
          <EditActions busy={busy} onRun={run} onDone={() => setEditing(null)} />
        ) : (
          <CodeActions code={view.code} doc={view.doc} isSong={view.stageId === null} canEdit={view.stageId !== null} onEdit={startEdit} />
        )}
      </header>
      {view.stageId && view.custom !== undefined ? (
        <CustomCodeBar stageId={view.stageId} playing={view.playing} />
      ) : null}
      {view.stageId === null || isEditing ? (
        <p className="code-note">{view.stageId === null ? L.songNote : L.editNote}</p>
      ) : null}
      {error && isEditing ? <p className="code-error" role="alert">{error}</p> : null}
      <div className="code-body">
        {isEditing && editing ? (
          <CodeEditor
            value={editing.draft}
            label={L.editor(view.label)}
            onChange={(draft) => setEditing({ ...editing, draft })}
            onRun={run}
          />
        ) : (
          <CodeHighlight code={view.code} />
        )}
      </div>
    </section>
  );
}

export default CodePanel;
