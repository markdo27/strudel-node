// SPDX-License-Identifier: AGPL-3.0-or-later
import { liveEngine } from '../audio/live-engine';
import { isOfflineSessionBusy } from '../audio/audio-session';
import { togglePlayback } from '../components/playback';
import { launchPart } from '../components/tracks/launch-part';
import { getTransportSnapshot } from '../components/visual-bus';
import { usePatchStore } from '../store/usePatchStore';
import { targetAvailable, targetKey, targetKnob, type MidiTarget } from './mapping';
import type { PatchDocument } from '../model/schema';

let lastGesture: { key: string; at: number; result: PatchDocument } | null = null;

/** Stable node ids, never row positions. Missing/replaced nodes are inert. */
export function applyMidiTarget(target: MidiTarget, value: number, now = performance.now()): void {
  const store = usePatchStore.getState();
  if (!targetAvailable(target, store.doc)) return;
  if (!Number.isInteger(value) || value < 0 || value > 127) return;
  const key = targetKey(target);
  const recordHistory = !lastGesture || lastGesture.key !== key || store.doc !== lastGesture.result || now - lastGesture.at > 350;
  if (target.action === 'level' && target.nodeId) {
    const node = store.doc.nodes.find((n) => n.id === target.nodeId);
    const db = Math.round((-24 + value / 127 * 30) * 10) / 10;
    if (node?.kind !== 'sound' || (node.level ?? 0) === db) return;
    // One turn of a knob is one undo step, rather than 128 history entries.
    store.setSoundLevel(target.nodeId, db, recordHistory);
    lastGesture = { key, at: now, result: usePatchStore.getState().doc };
  } else if (target.action === 'param' && target.nodeId && target.param) {
    const knob = targetKnob(target, store.doc);
    const node = store.doc.nodes.find((item) => item.id === target.nodeId);
    if (!knob || !node || (node.kind !== 'sound' && node.kind !== 'fx')) return;
    const linear = knob.min + value / 127 * (knob.max - knob.min);
    const next = knob.scale ? knob.scale.fromPosition(value / 127 * 100) : Math.min(knob.max, Math.max(knob.min, Math.round(linear / knob.step) * knob.step));
    if ((node.params as unknown as Record<string, unknown>)[target.param] === next) return;
    store.updateNodeParams(target.nodeId, { [target.param]: next }, recordHistory);
    lastGesture = { key, at: now, result: usePatchStore.getState().doc };
  } else if (target.action === 'mute' && target.nodeId) store.toggleNodeMute(target.nodeId);
  else if (target.action === 'solo' && target.nodeId) store.toggleNodeSolo(target.nodeId);
  else if (target.action === 'stage' && target.nodeId) launchPart(target.nodeId);
  else if (target.action === 'stop') {
    const snapshot = getTransportSnapshot();
    if (snapshot.playing || snapshot.starting || liveEngine.isPlaying()) void togglePlayback();
  } else if (target.action === 'play') {
    if (liveEngine.isPlaying() || getTransportSnapshot().starting) return;
    if (isOfflineSessionBusy()) { store.showToast('warn', 'Finish the export before starting MIDI playback.'); return; }
    // MIDI events cannot unlock autoplay. A real click on PLAY must unlock this tab first.
    const ctx = liveEngine.getAudioContext();
    if (!ctx || ctx.state !== 'running') { store.showToast('info', 'Click PLAY once to enable audio, then use your MIDI controller.'); return; }
    void togglePlayback();
  }
}

export function clearMidiGestureHistory(): void { lastGesture = null; }
