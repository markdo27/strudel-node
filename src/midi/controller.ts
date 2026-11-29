// SPDX-License-Identifier: AGPL-3.0-or-later
import { decodeMidi, type MidiMessage } from './mapping';

export interface MidiDevice { id: string; name: string }
export interface MidiConnectionState { devices: MidiDevice[]; selectedId: string; connected: boolean }

// A reconnect creates a new controller (and may return a new MIDIInput object for the same
// port). Its listener must wait until the previous owner's close has finished.
const closingPorts = new Map<string, Promise<void>>();

/** Owns only the selected input. Other browser clients keep their event listeners. */
export class MidiController {
  private access: MIDIAccess | null = null;
  private selectedId = '';
  private input: MIDIInput | null = null;
  private bindingEpoch = 0;
  private epoch = 0;
  private message = (event: MIDIMessageEvent): void => {
    const message = event.data && decodeMidi(event.data);
    if (message) this.onMessage(message);
  };
  private stateChange = (): void => this.refresh();

  constructor(
    private readonly request: () => Promise<MIDIAccess>,
    private readonly onMessage: (message: MidiMessage) => void,
    private readonly onState: (state: MidiConnectionState) => void,
    private readonly onCloseError: () => void = () => undefined,
  ) {}

  async connect(): Promise<void> {
    const epoch = ++this.epoch;
    const access = await this.request();
    if (epoch !== this.epoch) return;
    this.release();
    this.access = access;
    access.addEventListener('statechange', this.stateChange);
    this.refresh();
  }

  select(id: string): void { this.selectedId = id; this.refresh(); }

  disconnect(): void {
    this.epoch += 1;
    this.release();
    this.selectedId = '';
    this.onState({ devices: [], selectedId: '', connected: false });
  }

  private release(): void {
    this.bindingEpoch += 1;
    this.access?.removeEventListener('statechange', this.stateChange);
    this.access = null;
    this.detachInput();
  }

  private detachInput(): void {
    const input = this.input;
    this.input = null;
    if (!input) return;
    input.removeEventListener('midimessage', this.message);
    let pending: Promise<void>;
    try { pending = Promise.resolve(input.close()).then(() => undefined, this.onCloseError); }
    catch { this.onCloseError(); return; }
    closingPorts.set(input.id, pending);
    void pending.then(() => { if (closingPorts.get(input.id) === pending) closingPorts.delete(input.id); });
  }

  private refresh(): void {
    if (!this.access) return;
    const inputs = [...this.access.inputs.values()].filter((port) => port.state !== 'disconnected');
    // Keep the selected id while unplugged: reconnecting the same controller restores it.
    if (!this.selectedId) this.selectedId = inputs[0]?.id ?? '';
    const next = inputs.find((port) => port.id === this.selectedId) ?? null;
    if (next !== this.input) {
      const epoch = ++this.bindingEpoch;
      this.detachInput();
      const attach = () => {
        if (epoch !== this.bindingEpoch || !this.access || !next || next.state === 'disconnected') return;
        this.input = next;
        next.addEventListener('midimessage', this.message);
      };
      const closePending = next && closingPorts.get(next.id);
      if (closePending) void closePending.then(attach);
      else attach();
    }
    this.onState({ devices: inputs.map((port) => ({ id: port.id, name: port.name || 'MIDI input' })), selectedId: this.selectedId, connected: true });
  }
}
