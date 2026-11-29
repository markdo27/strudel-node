import { describe, expect, it } from 'vitest';
import { createHapSoundLookup } from '../../src/audio/hap-trigger';
import { createListenerSet } from '../../src/audio/listener-set';
import { transitionGateTime } from '../../src/audio/stage-transitions';
import type { SoundNode } from '../../src/model/schema';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';

describe('hap sound lookup', () => {
  const doc = STARTER_RIGS[0].build();
  const sounds = doc.nodes.filter((n): n is SoundNode => n.kind === 'sound');

  it('prefers the _nodeId tag', () => {
    const lookup = createHapSoundLookup();
    expect(lookup(doc, { _nodeId: 'tagged', orbit: sounds[0].orbitId })).toBe('tagged');
  });

  it('finds the sound by its orbit when the code has no tag (CODE panel code)', () => {
    const lookup = createHapSoundLookup();
    for (const sound of sounds) expect(lookup(doc, { orbit: sound.orbitId })).toBe(sound.id);
  });

  it('gives null for an unknown orbit, no value or no document', () => {
    const lookup = createHapSoundLookup();
    expect(lookup(doc, { orbit: 123456 })).toBeNull();
    expect(lookup(doc, undefined)).toBeNull();
    expect(lookup(null, { orbit: sounds[0].orbitId })).toBeNull();
  });

  it('follows a new document', () => {
    const lookup = createHapSoundLookup();
    const orbit = sounds[0].orbitId;
    expect(lookup(doc, { orbit })).toBe(sounds[0].id);
    const renamed = { ...doc, nodes: doc.nodes.map((n) => (n.kind === 'sound' && n.orbitId === orbit ? { ...n, id: 'moved' } : n)) };
    expect(lookup(renamed, { orbit })).toBe('moved');
  });
});

describe('stage transition gate', () => {
  it('waits while the change is more than a quarter second away', () => {
    // 120 BPM: one cycle (bar) is 2 s.
    expect(transitionGateTime(4, 120, 3, 10, 0)).toBeNull();
    expect(transitionGateTime(Number.NaN, 120, 3, 10, 0)).toBeNull();
  });

  it('schedules the gate on the bar line plus the scheduler latency', () => {
    const at = transitionGateTime(4, 120, 3.9, 10, 0.1);
    expect(at).toBeCloseTo(10 + 0.2 + 0.05 - 0.004, 6);
  });

  it('never schedules in the past', () => {
    expect(transitionGateTime(4, 120, 4.5, 10, 0)).toBe(10);
  });
});

describe('listener set', () => {
  it('keeps calling the others when one listener throws, and unsubscribes', () => {
    const set = createListenerSet<number>();
    const seen: number[] = [];
    set.subscribe(() => {
      throw new Error('boom');
    });
    const off = set.subscribe((v) => seen.push(v));
    set.emit(1);
    off();
    set.emit(2);
    expect(seen).toEqual([1]);
  });
});
