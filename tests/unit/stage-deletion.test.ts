import { expect, it } from 'vitest';
import { createStageSequencer } from '../../src/audio/stage-sequencer';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';

it('follows the adjacent stage selected by the editor when the playing stage is deleted', () => {
  const doc = STARTER_RIGS[0].build();
  const sequencer = createStageSequencer('main', 'loop');
  sequencer.advanceToCycle(1, doc);
  doc.nodes = doc.nodes.filter((node) => node.id !== 'main');
  doc.edges = doc.edges.filter((edge) => edge.target !== 'main');
  doc.stageOrder = doc.stageOrder.filter((id) => id !== 'main');
  doc.transport.activeStageId = 'break';
  const tick = sequencer.advanceToCycle(1.5, doc);
  expect(tick.currentStageId).toBe('break');
  expect(tick.stageChanged).toBe(true);
});
