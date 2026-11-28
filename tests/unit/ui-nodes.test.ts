// tests/unit/ui-nodes.test.ts
import { describe, it, expect } from 'vitest';
import { getCableVisualState } from '../../src/components/edges/SignalCableEdge';
import { COMPACT_KNOB_LABELS } from '../../src/components/nodes/SoundNodeCard';

describe('Stage Collector visual rules & beginner-friendly labels', () => {
  it('highlights cables feeding the active or hovered stage and dims inactive stage cables to 0.18', () => {
    expect(getCableVisualState({ belongsToActiveStage: true, hovered: false }).opacity).toBeGreaterThan(0.85);
    expect(getCableVisualState({ belongsToActiveStage: false, hovered: false }).opacity).toBeCloseTo(0.18, 2);
    expect(getCableVisualState({ belongsToActiveStage: false, hovered: true }).opacity).toBeGreaterThan(0.85);
  });

  it('uses zero Strudel/DSP jargon on compact Sound Node labels', () => {
    const forbidden = ['lpq', 'pdecay', 'struct', 'cps', 'orbit', 'lpenv'];
    const labels = Object.values(COMPACT_KNOB_LABELS).flat().map((s) => s.toLowerCase());
    for (const bad of forbidden) {
      expect(labels).not.toContain(bad);
    }
  });
});
