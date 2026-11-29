// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { continuousTarget, controlLabel, midiTargets, targetAvailable, targetKey } from '../../midi/mapping';
import { midiSupportMessage, useMidiStore } from '../../midi/store';
import { usePatchStore } from '../../store/usePatchStore';
import { MIDI_LABELS as L } from './midi-labels';
import '../../styles/midi.css';

const FOCUSABLE = 'button:not(:disabled), select:not(:disabled), summary, [tabindex="0"]';

function MidiPanel({ onClose }: { onClose: () => void }) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const state = useMidiStore();
  const doc = usePatchStore((s) => s.doc);
  const targets = midiTargets(doc);
  const [selected, setSelected] = useState('play:');
  const option = targets.find((item) => item.key === selected) ?? targets[0];
  const unsupported = midiSupportMessage();
  const hasInput = state.devices.some((device) => device.id === state.selectedId);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    panelRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault(); event.stopImmediatePropagation();
        closeRef.current(); return;
      }
      if (event.key !== 'Tab') return;
      const panel = panelRef.current;
      if (!panel) return;
      const items = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const first = items[0], last = items[items.length - 1];
      if (!first) { event.preventDefault(); panel.focus(); return; }
      if (event.shiftKey && (document.activeElement === first || !panel.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !panel.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', keydown, true);
    return () => {
      useMidiStore.getState().learn(null);
      window.removeEventListener('keydown', keydown, true);
      if (previous?.isConnected) previous.focus();
    };
  }, []);

  return <div className="modal-backdrop midi-backdrop" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="midi-panel" ref={panelRef} role="dialog" aria-modal="true" aria-labelledby="midi-title" tabIndex={-1}>
      <header className="modal-head"><h2 id="midi-title">{L.title}</h2><button type="button" className="btn" aria-label={L.closeTitle} onClick={onClose}>{L.close}</button></header>
      <div className="midi-panel-body">
        <p className="midi-note">{L.note}</p>
        {unsupported ? <p role="status" className="midi-message">{unsupported}</p> : null}
        {!state.connected ? <button type="button" className="btn accent" disabled={!!unsupported || state.status === 'connecting'} onClick={() => void state.connect()}>
          {state.status === 'connecting' ? L.connecting : L.connect}
        </button> : <div className="midi-device-row">
          <label>{L.input}<select aria-label={L.input} value={hasInput ? state.selectedId : ''} onChange={(event) => state.selectInput(event.currentTarget.value)}>
            {!hasInput ? <option value="">{state.devices.length ? L.selectInput : L.noInputs}</option> : null}
            {state.devices.map((device) => <option key={device.id} value={device.id}>{device.name}</option>)}
          </select></label>
          <button type="button" className="btn" onClick={state.disconnect}>{L.disconnect}</button>
        </div>}
        {state.status === 'connecting' ? <button type="button" className="btn" onClick={state.disconnect}>{L.cancelConnection}</button> : null}
        {state.connected && !hasInput ? <p role="status" className="midi-message">{L.connectHint}</p> : null}
        {state.connected ? <div className="midi-learn-row">
          <label>{L.target}<select aria-label={L.target} value={option.key} disabled={!!state.learning} onChange={(event) => setSelected(event.currentTarget.value)}>
            {targets.map((target) => <option key={target.key} value={target.key}>{target.label}</option>)}
          </select></label>
          {state.learning ? <button type="button" className="btn" onClick={() => state.learn(null)}>{L.cancelLearn}</button>
            : <button type="button" className="btn accent" disabled={!hasInput} onClick={() => state.learn(option.target)}>{L.learn}</button>}
        </div> : null}
        {state.learning ? <p className="midi-message" role="status">{continuousTarget(state.learning) ? L.learnContinuous : L.learnButton}</p> : null}
        {state.message ? <p className="midi-message" role="status">{state.message}</p> : null}
        <ul className="midi-mappings" aria-label={L.mappings}>
          {state.mappings.map((mapping) => {
            const key = targetKey(mapping.target);
            const available = targetAvailable(mapping.target, doc);
            const label = available ? targets.find((target) => target.key === key)?.label : L.unavailableTarget;
            return <li key={key} className={available ? '' : 'unavailable'}>
              <span><strong>{label}</strong><small>{controlLabel(mapping.control)}</small></span>
              <button type="button" className="btn" aria-label={L.removeTitle(label)} onClick={() => state.removeMapping(key)}>{L.remove}</button>
            </li>;
          })}
        </ul>
        <details className="midi-help"><summary>{L.setup}</summary>
          <p>{L.setupLearn}</p><p>{L.setupAudio}</p><p>{L.setupScope}</p>
        </details>
      </div>
    </div>
  </div>;
}

/** Keep mounted in the transport bar; opening the panel never requests access by itself. */
export function MidiControls() {
  const [open, setOpen] = useState(false);
  const connected = useMidiStore((state) => state.connected && state.devices.some((device) => device.id === state.selectedId));
  useEffect(() => () => useMidiStore.getState().disconnect(), []);
  return <>
    <button type="button" className={`btn midi-button ${connected ? 'active' : ''}`} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} title={L.buttonTitle}>
      {L.button}{connected ? <span className="midi-connected-dot" aria-label={L.connected} /> : null}
    </button>
    {open ? createPortal(<MidiPanel onClose={() => setOpen(false)} />, document.body) : null}
  </>;
}
