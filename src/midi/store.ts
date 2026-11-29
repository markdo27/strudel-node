// SPDX-License-Identifier: AGPL-3.0-or-later
import { create } from 'zustand';
import { applyMidiTarget, clearMidiGestureHistory } from './actions';
import { MidiController, type MidiConnectionState } from './controller';
import { continuousTarget, controlKey, controlLabel, MIDI_STORAGE_KEY, parseMappings, targetAvailable, targetKey, type MidiMapping, type MidiMessage, type MidiTarget } from './mapping';
import { usePatchStore } from '../store/usePatchStore';

interface MidiState extends MidiConnectionState {
  status: 'idle' | 'connecting' | 'ready' | 'error';
  message: string;
  mappings: MidiMapping[];
  learning: MidiTarget | null;
  lastInput: string;
  connect: () => Promise<void>;
  disconnect: () => void;
  selectInput: (id: string) => void;
  learn: (target: MidiTarget | null) => void;
  removeMapping: (key: string) => void;
}

function loadMappings(): MidiMapping[] {
  try { return parseMappings(localStorage.getItem(MIDI_STORAGE_KEY)); } catch { return []; }
}
function saveMappings(mappings: MidiMapping[]): void {
  try { localStorage.setItem(MIDI_STORAGE_KEY, JSON.stringify(mappings)); }
  catch { useMidiStore.setState({ message: 'Mappings work for this session, but the browser could not save them.' }); }
}
export function midiSupportMessage(): string | null {
  if (typeof navigator === 'undefined' || typeof navigator.requestMIDIAccess !== 'function') return 'Web MIDI is unavailable here. Open this studio in a browser with Web MIDI support.';
  if (typeof window !== 'undefined' && window.isSecureContext === false) return 'MIDI needs HTTPS or localhost.';
  return null;
}

const held = new Set<string>();
let controller: MidiController | null = null;
let unsubscribeDocument: (() => void) | null = null;
let connectToken = 0;

/** Exposed for deterministic controller tests; real events come only from the selected input. */
export function receiveMidi(message: MidiMessage): void {
  const state = useMidiStore.getState();
  const key = controlKey(message);
  const down = message.kind === 'note' ? message.value > 0 : message.value >= 64;
  const wasDown = held.has(key);
  if (down) held.add(key); else held.delete(key);
  if (state.learning) {
    if (message.kind === 'note' && !down) return;
    if (continuousTarget(state.learning) && message.kind !== 'cc') {
      useMidiStore.setState({ message: 'This target needs a CC knob or fader. Move one to learn it.' }); return;
    }
    if (!targetAvailable(state.learning, usePatchStore.getState().doc)) { useMidiStore.setState({ learning: null, message: 'That track or part is no longer available.' }); return; }
    const mapping = { control: { kind: message.kind, channel: message.channel, number: message.number }, target: state.learning };
    const mappings = state.mappings.filter((m) => controlKey(m.control) !== key && targetKey(m.target) !== targetKey(state.learning!));
    if (mappings.length >= 128) { useMidiStore.setState({ message: 'Remove a mapping before adding another. Up to 128 controls can be mapped.' }); return; }
    mappings.push(mapping);
    useMidiStore.setState({ mappings, learning: null, message: `Learned ${controlLabel(message)}.`, lastInput: controlLabel(message) });
    saveMappings(mappings);
    return; // Learning never also executes the newly assigned action.
  }
  const mapping = state.mappings.find((item) => controlKey(item.control) === key);
  if (!mapping || (!continuousTarget(mapping.target) && (!down || wasDown))) return;
  applyMidiTarget(mapping.target, message.value);
}

export const useMidiStore = create<MidiState>((set, get) => ({
  status: 'idle', message: '', mappings: loadMappings(), learning: null, lastInput: '', devices: [], selectedId: '', connected: false,
  connect: async () => {
    if (get().status === 'connecting' || get().connected) return;
    const unsupported = midiSupportMessage();
    if (unsupported) { set({ status: 'error', message: unsupported }); return; }
    const token = ++connectToken;
    set({ status: 'connecting', message: '' });
    controller = new MidiController(() => navigator.requestMIDIAccess({ sysex: false }), receiveMidi, (state) => {
      held.clear();
      set({ ...state, status: state.connected ? 'ready' : 'idle', learning: null });
    }, () => set({ message: 'The MIDI input could not close cleanly. Unplug it if another app cannot access it.' }));
    try {
      await controller.connect();
      if (token !== connectToken) return;
      unsubscribeDocument = usePatchStore.subscribe((next, previous) => {
        if (next.documentLoads !== previous.documentLoads) {
          held.clear(); clearMidiGestureHistory(); set({ learning: null });
        }
      });
    } catch (error) {
      if (token !== connectToken) return;
      controller?.disconnect(); controller = null;
      const name = error && typeof error === 'object' && 'name' in error ? error.name : '';
      const denied = name === 'NotAllowedError' || name === 'SecurityError';
      set({ status: 'error', message: denied ? 'MIDI access was denied. Allow MIDI for this site in browser settings, then reconnect.' : 'MIDI could not connect. Check the device and try again.' });
    }
  },
  disconnect: () => {
    connectToken += 1; controller?.disconnect(); controller = null;
    unsubscribeDocument?.(); unsubscribeDocument = null;
    held.clear(); clearMidiGestureHistory();
    set({ status: 'idle', learning: null, message: '', lastInput: '', connected: false, devices: [], selectedId: '' });
  },
  selectInput: (id) => { held.clear(); set({ learning: null }); controller?.select(id); },
  learn: (target) => { held.clear(); set({ learning: target, message: '' }); },
  removeMapping: (key) => {
    const mappings = get().mappings.filter((mapping) => targetKey(mapping.target) !== key);
    set({ mappings }); saveMappings(mappings);
  },
}));
