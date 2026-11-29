// SPDX-License-Identifier: AGPL-3.0-or-later
import type { PatchDocument } from '../model/schema';
import { COMPACT_KNOBS, FX_CONTROLS, type KnobDef } from '../components/nodes/knob-defs';

export type MidiAction = 'level' | 'param' | 'mute' | 'solo' | 'stage' | 'play' | 'stop';
export interface MidiTarget { action: MidiAction; nodeId?: string; identity?: string; param?: string }
export interface MidiControl { kind: 'cc' | 'note'; channel: number; number: number }
export interface MidiMessage extends MidiControl { value: number }
export interface MidiMapping { control: MidiControl; target: MidiTarget }
export interface MidiTargetOption { key: string; label: string; target: MidiTarget }
export const MIDI_STORAGE_KEY = 'strudel-node:midi-mappings:v1';

/** Only ordinary 7-bit CC and note messages are controller inputs. No SysEx or clock. */
export function decodeMidi(data: ArrayLike<number>): MidiMessage | null {
  if (data.length !== 3 || !Array.from(data).every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) return null;
  const status = data[0], command = status & 0xf0;
  if (status < 0x80 || data[1] > 127 || data[2] > 127) return null;
  if (command !== 0xb0 && command !== 0x90 && command !== 0x80) return null;
  return { kind: command === 0xb0 ? 'cc' : 'note', channel: (status & 15) + 1, number: data[1], value: command === 0x80 ? 0 : data[2] };
}

export function controlKey(control: MidiControl): string {
  return `${control.kind}:${control.channel}:${control.number}`;
}
export function targetKey(target: MidiTarget): string { return `${target.action}:${target.nodeId ?? ''}${target.param ? `:${target.param}` : ''}`; }
export function controlLabel(control: MidiControl): string {
  return `${control.kind === 'cc' ? 'CC' : 'Note'} ${control.number} · Ch ${control.channel}`;
}

export function midiTargets(doc: PatchDocument): MidiTargetOption[] {
  const result: MidiTargetOption[] = [
    { key: 'play:', label: 'Transport · Play', target: { action: 'play' } },
    { key: 'stop:', label: 'Transport · Stop', target: { action: 'stop' } },
  ];
  for (const node of doc.nodes) {
    if (node.kind !== 'sound' && node.kind !== 'fx') continue;
    const identity = `${node.kind === 'sound' ? node.soundType : node.fxType}:${node.presetId}`;
    if (node.kind === 'sound') {
      for (const action of ['level', 'mute', 'solo'] as const) {
        const target = { action, nodeId: node.id, identity };
        result.push({ key: targetKey(target), label: `${node.label} · ${action === 'level' ? 'Volume' : action === 'mute' ? 'Mute' : 'Solo'}`, target });
      }
    }
    const knobs = node.kind === 'sound' ? COMPACT_KNOBS[node.soundType] : FX_CONTROLS[node.fxType].knobs;
    for (const knob of knobs) {
      const target: MidiTarget = { action: 'param', nodeId: node.id, identity, param: knob.key };
      result.push({ key: targetKey(target), label: `${node.label} · ${knob.label}`, target });
    }
  }
  for (const id of doc.stageOrder) {
    const stage = doc.nodes.find((n) => n.id === id && n.kind === 'stage');
    if (!stage || stage.kind !== 'stage') continue;
    const target: MidiTarget = { action: 'stage', nodeId: stage.id, identity: stage.stageKind };
    result.push({ key: targetKey(target), label: `Launch · ${stage.label}`, target });
  }
  return result;
}

export function targetKnob(target: MidiTarget, doc: PatchDocument): KnobDef | undefined {
  const node = doc.nodes.find((item) => item.id === target.nodeId);
  if (!node || (node.kind !== 'sound' && node.kind !== 'fx')) return undefined;
  const knobs = node.kind === 'sound' ? COMPACT_KNOBS[node.soundType] : FX_CONTROLS[node.fxType].knobs;
  return knobs.find((knob) => knob.key === target.param);
}

export function continuousTarget(target: MidiTarget): boolean { return target.action === 'level' || target.action === 'param'; }

export function targetAvailable(target: MidiTarget, doc: PatchDocument): boolean {
  return midiTargets(doc).some((option) => targetKey(option.target) === targetKey(target) && option.target.identity === target.identity);
}

export function parseMappings(raw: string | null): MidiMapping[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value) || value.length > 128) return [];
    const mappings: MidiMapping[] = [];
    const controls = new Set<string>(), targets = new Set<string>();
    for (const item of value) {
      if (!item || typeof item !== 'object') return [];
      const { control, target } = item;
      if (!control || !target || !['cc', 'note'].includes(control.kind) || !Number.isInteger(control.channel) || control.channel < 1 || control.channel > 16 || !Number.isInteger(control.number) || control.number < 0 || control.number > 127) return [];
      if (!['level', 'param', 'mute', 'solo', 'stage', 'play', 'stop'].includes(target.action)) return [];
      const needsNode = !['play', 'stop'].includes(target.action);
      if (needsNode && (typeof target.nodeId !== 'string' || target.nodeId.length > 200 || typeof target.identity !== 'string' || target.identity.length > 200)) return [];
      if (continuousTarget(target) && control.kind !== 'cc') return [];
      if (target.action === 'param' && (typeof target.param !== 'string' || target.param.length > 80)) return [];
      const clean: MidiMapping = {
        control: { kind: control.kind, channel: control.channel, number: control.number },
        target: needsNode ? { action: target.action, nodeId: target.nodeId, identity: target.identity, ...(target.action === 'param' ? { param: target.param } : {}) } : { action: target.action },
      };
      const ck = controlKey(clean.control), tk = targetKey(clean.target);
      if (controls.has(ck) || targets.has(tk)) return [];
      controls.add(ck); targets.add(tk); mappings.push(clean);
    }
    return mappings;
  } catch { return []; }
}
