import { afterEach, describe, expect, it, vi } from 'vitest';
import { MidiController } from '../../src/midi/controller';
import { decodeMidi, midiTargets, parseMappings, targetAvailable, targetKey, type MidiMessage } from '../../src/midi/mapping';
import { applyMidiTarget, clearMidiGestureHistory } from '../../src/midi/actions';
import { receiveMidi, useMidiStore } from '../../src/midi/store';
import { usePatchStore } from '../../src/store/usePatchStore';
import { liveEngine } from '../../src/audio/live-engine';

class Input extends EventTarget {
  constructor(readonly id: string, readonly name: string, public state = 'connected') { super(); }
  close = vi.fn(async () => this);
  send(data: number[]): void {
    const event = new Event('midimessage');
    Object.defineProperty(event, 'data', { value: new Uint8Array(data) });
    this.dispatchEvent(event);
  }
}
class Access extends EventTarget {
  inputs = new Map<string, Input>();
  constructor(...inputs: Input[]) { super(); for (const input of inputs) this.inputs.set(input.id, input); }
}
const asAccess = (access: Access) => access as unknown as MIDIAccess;
const cc = (number: number, value: number, channel = 1): MidiMessage => ({ kind: 'cc', number, value, channel });
function target(action: string) {
  const doc = usePatchStore.getState().doc;
  return midiTargets(doc).find((item) => item.target.action === action && (action === 'stage' || !item.target.nodeId || doc.nodes.find((n) => n.id === item.target.nodeId)?.kind === 'sound'))!.target;
}

afterEach(() => {
  useMidiStore.getState().disconnect();
  useMidiStore.setState({ mappings: [], learning: null });
  localStorage.clear(); clearMidiGestureHistory();
  vi.restoreAllMocks(); vi.unstubAllGlobals();
});

describe('MIDI messages and stored mappings', () => {
  it('decodes channel 16 and treats note-off and zero velocity as release', () => {
    expect(decodeMidi([0xbf, 74, 100])).toEqual(cc(74, 100, 16));
    expect(decodeMidi([0x92, 60, 0])).toEqual({ kind: 'note', number: 60, value: 0, channel: 3 });
    expect(decodeMidi([0x82, 60, 77])?.value).toBe(0);
  });
  it.each([[0xf0, 1, 2], [0xf8], [0xb0, 128, 2], [0xb0, 1, 128], [0xb0, 1], [0x70, 1, 2], [0xb0, 1.1, 2]])('ignores malformed/system message %s', (...bytes) => {
    expect(decodeMidi(bytes)).toBeNull();
  });
  it('validates stored data and never accepts a note as a continuous control', () => {
    const good = [{ control: { kind: 'cc', channel: 1, number: 7 }, target: { action: 'play' } }];
    expect(parseMappings(JSON.stringify(good))).toEqual(good);
    expect(parseMappings('oops')).toEqual([]);
    expect(parseMappings(JSON.stringify([...good, ...good]))).toEqual([]);
    expect(parseMappings(JSON.stringify([{ control: { kind: 'note', channel: 1, number: 1 }, target: { action: 'level', nodeId: 'kick', identity: 'kick:preset' } }]))).toEqual([]);
  });
});

describe('selected device lifecycle', () => {
  it('does not request MIDI until explicitly connected, filters input, hotplugs and disposes', async () => {
    const first = new Input('a', 'Knobs'), second = new Input('b', 'Pads');
    const access = new Access(first, second), request = vi.fn(async () => asAccess(access));
    const received = vi.fn(), changed = vi.fn();
    const controller = new MidiController(request, received, changed);
    expect(request).not.toHaveBeenCalled();
    await controller.connect();
    first.send([0xb0, 7, 90]); second.send([0xb0, 7, 80]);
    expect(received).toHaveBeenCalledExactlyOnceWith(cc(7, 90));
    controller.select('b'); first.send([0xb0, 7, 10]); second.send([0xb0, 7, 70]);
    expect(received).toHaveBeenCalledTimes(2);
    expect(first.close).toHaveBeenCalledOnce();
    second.state = 'disconnected'; access.dispatchEvent(new Event('statechange'));
    second.send([0xb0, 7, 40]); expect(received).toHaveBeenCalledTimes(2);
    expect(changed.mock.lastCall?.[0]).toMatchObject({ selectedId: 'b', devices: [{ id: 'a', name: 'Knobs' }] });
    second.state = 'connected'; access.dispatchEvent(new Event('statechange'));
    await Promise.resolve(); await Promise.resolve();
    second.send([0xb0, 7, 50]); expect(received).toHaveBeenCalledTimes(3);
    controller.disconnect(); second.send([0xb0, 7, 10]); expect(received).toHaveBeenCalledTimes(3);
    expect(second.close).toHaveBeenCalledTimes(2);
  });
  it('a permission request resolving after disconnect never binds a device', async () => {
    const input = new Input('a', 'Knobs'), access = new Access(input), received = vi.fn();
    let resolve!: (value: MIDIAccess) => void;
    const controller = new MidiController(() => new Promise((done) => { resolve = done; }), received, vi.fn());
    const pending = controller.connect(); controller.disconnect(); resolve(asAccess(access)); await pending;
    input.send([0xb0, 7, 10]); expect(received).not.toHaveBeenCalled();
  });
  it('waits for an old port close before rebinding it, and reports close rejection', async () => {
    const first = new Input('a', 'Knobs'), second = new Input('b', 'Pads');
    const access = new Access(first, second), received = vi.fn(), closeError = vi.fn();
    let resolve!: () => void;
    first.close.mockImplementationOnce(() => new Promise<Input>((done) => { resolve = () => done(first); }));
    const controller = new MidiController(async () => asAccess(access), received, vi.fn(), closeError);
    await controller.connect();
    controller.select('b'); controller.select('a');
    first.send([0xb0, 7, 10]); expect(received).not.toHaveBeenCalled();
    resolve(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    first.send([0xb0, 7, 10]); expect(received).toHaveBeenCalledOnce();
    first.close.mockRejectedValueOnce(new Error('busy'));
    controller.disconnect();
    await Promise.resolve(); await Promise.resolve();
    expect(closeError).toHaveBeenCalledOnce();
    first.send([0xb0, 7, 20]); expect(received).toHaveBeenCalledOnce();
  });
  it('reports denied permission, never requests SysEx and handles unsupported browsers', async () => {
    const request = vi.fn().mockRejectedValue(new DOMException('Blocked', 'NotAllowedError'));
    vi.stubGlobal('navigator', { requestMIDIAccess: request });
    await useMidiStore.getState().connect();
    expect(request).toHaveBeenCalledExactlyOnceWith({ sysex: false });
    expect(useMidiStore.getState()).toMatchObject({ connected: false, status: 'error' });
    expect(useMidiStore.getState().message).toContain('denied');
    vi.stubGlobal('navigator', {});
    await useMidiStore.getState().connect();
    expect(useMidiStore.getState().message).toContain('unavailable');
  });
  it('a new store connection waits for the previous connection to release the same port', async () => {
    const oldInput = new Input('shared', 'Knobs'), newInput = new Input('shared', 'Knobs');
    let resolve!: () => void;
    oldInput.close.mockImplementationOnce(() => new Promise<Input>((done) => { resolve = () => done(oldInput); }));
    const request = vi.fn().mockResolvedValueOnce(asAccess(new Access(oldInput))).mockResolvedValueOnce(asAccess(new Access(newInput)));
    vi.stubGlobal('navigator', { requestMIDIAccess: request });
    await useMidiStore.getState().connect();
    useMidiStore.getState().disconnect();
    await useMidiStore.getState().connect();
    usePatchStore.getState().loadRig('berlin-warehouse');
    useMidiStore.getState().learn(target('mute'));
    newInput.send([0xb0, 8, 100]);
    expect(useMidiStore.getState().learning).not.toBeNull();
    resolve(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    newInput.send([0xb0, 8, 100]);
    expect(useMidiStore.getState().learning).toBeNull();
    expect(useMidiStore.getState().mappings[0].control.number).toBe(8);
  });
});

describe('MIDI learn and real studio actions', () => {
  it('learns volume without moving it, then scales CC and groups undo history', () => {
    usePatchStore.getState().loadRig('berlin-warehouse');
    const volume = target('level'), before = usePatchStore.getState().past.length;
    useMidiStore.getState().learn(volume); receiveMidi(cc(7, 127));
    const node = () => usePatchStore.getState().doc.nodes.find((item) => item.id === volume.nodeId);
    expect(node()).not.toMatchObject({ level: 6 });
    expect(useMidiStore.getState().learning).toBeNull();
    receiveMidi(cc(7, 0)); expect(node()).toMatchObject({ level: -24 });
    receiveMidi(cc(7, 127)); expect(node()).toMatchObject({ level: 6 });
    expect(usePatchStore.getState().past.length).toBe(before + 1);
    expect(JSON.parse(localStorage.getItem('strudel-node:midi-mappings:v1')!)).toHaveLength(1);
  });
  it('rejects note learn for continuous knobs and maps real sound/FX parameter ranges', () => {
    usePatchStore.getState().loadRig('berlin-warehouse');
    const options = midiTargets(usePatchStore.getState().doc);
    const sound = options.find((item) => item.target.action === 'param' && item.target.param === 'punch')!.target;
    useMidiStore.getState().learn(sound);
    receiveMidi({ kind: 'note', channel: 1, number: 60, value: 100 });
    expect(useMidiStore.getState().learning).toEqual(sound);
    receiveMidi(cc(74, 0)); receiveMidi(cc(74, 127));
    expect(usePatchStore.getState().doc.nodes.find((node) => node.id === sound.nodeId)).toMatchObject({ params: { punch: 1 } });
    const fx = options.find((item) => item.target.action === 'param' && item.target.param === 'mix')!.target;
    applyMidiTarget(fx, 0); expect(usePatchStore.getState().doc.nodes.find((node) => node.id === fx.nodeId)).toMatchObject({ params: { mix: 0 } });
    applyMidiTarget(fx, 127); expect(usePatchStore.getState().doc.nodes.find((node) => node.id === fx.nodeId)).toMatchObject({ params: { mix: 1 } });
  });
  it('mute toggles once on press, never on release or repeated held messages; channel is respected', () => {
    usePatchStore.getState().loadRig('berlin-warehouse');
    const mute = target('mute');
    useMidiStore.getState().learn(mute); receiveMidi({ kind: 'note', channel: 2, number: 60, value: 100 });
    const read = () => usePatchStore.getState().doc.nodes.find((item) => item.id === mute.nodeId);
    receiveMidi({ kind: 'note', channel: 2, number: 60, value: 0 });
    receiveMidi({ kind: 'note', channel: 1, number: 60, value: 100 }); expect(read()).toMatchObject({ muted: false });
    receiveMidi({ kind: 'note', channel: 2, number: 60, value: 100 }); expect(read()).toMatchObject({ muted: true });
    receiveMidi({ kind: 'note', channel: 2, number: 60, value: 100 }); expect(read()).toMatchObject({ muted: true });
    receiveMidi({ kind: 'note', channel: 2, number: 60, value: 0 }); expect(read()).toMatchObject({ muted: true });
    receiveMidi({ kind: 'note', channel: 2, number: 60, value: 100 }); expect(read()).toMatchObject({ muted: false });
  });
  it('remapping a control replaces its old target and removing a mapping persists', () => {
    usePatchStore.getState().loadRig('berlin-warehouse');
    useMidiStore.getState().learn(target('mute')); receiveMidi(cc(8, 100));
    useMidiStore.getState().learn(target('solo')); receiveMidi(cc(8, 100));
    expect(useMidiStore.getState().mappings).toHaveLength(1);
    expect(useMidiStore.getState().mappings[0].target.action).toBe('solo');
    useMidiStore.getState().removeMapping(targetKey(target('solo')));
    expect(JSON.parse(localStorage.getItem('strudel-node:midi-mappings:v1')!)).toEqual([]);
  });
  it('deleted or replaced target never affects another node and Play does not bypass autoplay', () => {
    usePatchStore.getState().loadRig('berlin-warehouse');
    const volume = target('level');
    usePatchStore.getState().removeNode(volume.nodeId!);
    const doc = usePatchStore.getState().doc;
    expect(targetAvailable(volume, doc)).toBe(false);
    applyMidiTarget(volume, 127); expect(usePatchStore.getState().doc).toBe(doc);
    vi.spyOn(liveEngine, 'getAudioContext').mockReturnValue(null);
    vi.spyOn(liveEngine, 'isPlaying').mockReturnValue(false);
    applyMidiTarget({ action: 'play' }, 127);
    expect(usePatchStore.getState().toast?.text).toContain('Click PLAY once');
  });
  it('interleaved target edits create separate undo steps and a turn after Undo clears redo', () => {
    usePatchStore.getState().loadRig('berlin-warehouse');
    const volumes = midiTargets(usePatchStore.getState().doc).filter((item) => item.target.action === 'level');
    const a = volumes[0].target, b = volumes[1].target;
    const start = usePatchStore.getState().past.length;
    applyMidiTarget(a, 0, 1000);
    applyMidiTarget(b, 0, 1010);
    applyMidiTarget(a, 127, 1020);
    expect(usePatchStore.getState().past.length).toBe(start + 3);
    usePatchStore.getState().undo();
    expect(usePatchStore.getState().future.length).toBe(1);
    applyMidiTarget(a, 64, 1030);
    expect(usePatchStore.getState().future).toHaveLength(0);
    usePatchStore.getState().undo();
    expect(usePatchStore.getState().doc.nodes.find((node) => node.id === a.nodeId)).toMatchObject({ level: -24 });
  });
});
