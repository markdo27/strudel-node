import { useMemo, useState } from 'react';
import type { PatchDocument } from '../../model/schema';
import { useCodePanel } from '../../store/code-panel';
import { copyText } from '../export/download';
import { CODE_LABELS as L } from './code-labels';
import { strudelProgram, strudelUrl } from './code-sources';
import { backToNodes } from './run-custom-code';

/** How long "Copied" shows on the button. */
const COPIED_MS = 1600;

function CopyButton({ code }: { code: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const copy = () => {
    void copyText(code).then((ok) => {
      setState(ok ? 'copied' : 'failed');
      window.setTimeout(() => setState('idle'), COPIED_MS);
    });
  };
  return (
    <>
      <button type="button" className="btn code-btn" data-action="copy-code" title={L.copyTitle} onClick={copy}>
        {state === 'copied' ? L.copied : L.copy}
      </button>
      {state === 'failed' ? <span className="code-copy-failed" role="status">{L.copyFailed}</span> : null}
    </>
  );
}

function CloseButton() {
  return (
    <button type="button" className="btn code-btn" title={L.closeTitle} onClick={() => useCodePanel.getState().setOpen(false)}>
      {L.close}
    </button>
  );
}

interface CodeActionsProps {
  code: string;
  doc: PatchDocument;
  isSong: boolean;
  canEdit: boolean;
  onEdit: () => void;
}

/** View mode: copy, open in the Strudel REPL, edit a part, close. */
export function CodeActions({ code, doc, isSong, canEdit, onEdit }: CodeActionsProps) {
  // Copy and Open in Strudel share one program: samples, tempo, then the readable code.
  const program = useMemo(
    () => strudelProgram(code, doc.meta.bpm, window.location.origin, isSong),
    [code, doc.meta.bpm, isSong],
  );
  const href = useMemo(() => strudelUrl(program), [program]);
  return (
    <div className="code-actions">
      <CopyButton code={program} />
      <a className="btn code-btn" href={href} target="_blank" rel="noopener noreferrer" title={L.openStrudelTitle} data-action="open-strudel">
        {L.openStrudel}
      </a>
      {canEdit ? (
        <button type="button" className="btn code-btn" title={L.editTitle} data-action="edit-code" onClick={onEdit}>
          {L.edit}
        </button>
      ) : null}
      <CloseButton />
    </div>
  );
}

interface EditActionsProps {
  busy: boolean;
  onRun: () => void;
  onDone: () => void;
}

/** Edit mode: run the draft, or stop editing. */
export function EditActions({ busy, onRun, onDone }: EditActionsProps) {
  return (
    <div className="code-actions">
      <button type="button" className="btn accent code-btn" title={L.runTitle} data-action="run-code" disabled={busy} onClick={onRun}>
        {busy ? L.running : L.run}
      </button>
      <button type="button" className="btn code-btn" title={L.cancelTitle} data-action="done-code" onClick={onDone}>
        {L.cancel}
      </button>
      <CloseButton />
    </div>
  );
}

/** Says out loud that a part plays custom code, with the way back. */
export function CustomCodeBar({ stageId, playing }: { stageId: string; playing: boolean }) {
  return (
    <div className="code-custom-bar" role="status">
      <span className="code-custom-label">{playing ? L.customPlaying : L.customReady}</span>
      <span className="code-custom-note">{L.customNote}</span>
      <button type="button" className="btn code-btn" title={L.backToNodesTitle} data-action="back-to-nodes" onClick={() => backToNodes(stageId)}>
        {L.backToNodes}
      </button>
    </div>
  );
}
