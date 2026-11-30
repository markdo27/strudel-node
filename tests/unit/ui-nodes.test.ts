// tests/unit/ui-nodes.test.ts
import { describe, it, expect } from 'vitest';
import { getCableVisualState } from '../../src/components/edges/SignalCableEdge';
import { COMPACT_KNOB_LABELS } from '../../src/components/nodes/SoundNodeCard';

describe('Stage Collector visual rules & beginner-friendly labels', () => {
  it('tells active, hovered and inactive cables apart by colour, never by fading them out', () => {
    const active = getCableVisualState({ belongsToActiveStage: true, hovered: false });
    const idle = getCableVisualState({ belongsToActiveStage: false, hovered: false });
    const hovered = getCableVisualState({ belongsToActiveStage: false, hovered: true });
    for (const cable of [active, idle, hovered]) expect(cable.opacity).toBe(1);
    expect(new Set([active.stroke, idle.stroke, hovered.stroke]).size).toBe(3);
  });

  it('uses zero Strudel/DSP jargon on compact Sound Node labels', () => {
    const forbidden = ['lpq', 'pdecay', 'struct', 'cps', 'orbit', 'lpenv'];
    const labels = Object.values(COMPACT_KNOB_LABELS).flat().map((s) => s.toLowerCase());
    for (const bad of forbidden) {
      expect(labels).not.toContain(bad);
    }
  });
});
