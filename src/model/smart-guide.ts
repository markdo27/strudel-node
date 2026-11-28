import type { PatchDocument, SoundNode, StageNode } from './schema';
import type { TopologyAnalysis } from './topology';

export interface SmartGuideAdvice {
  stageId: string;
  stageLabel: string;
  message: string;
  quickAction?: {
    label: string;
    presetId?: string;
    kitId?: string;
    targetStageId: string;
    kind?: 'add-preset' | 'add-kit' | 'unplug-kick';
  };
}

function resolveActiveStage(doc: PatchDocument): StageNode | undefined {
  const byActive = doc.nodes.find(
    (node): node is StageNode => node.kind === 'stage' && node.id === doc.transport.activeStageId,
  );
  if (byActive) return byActive;

  for (const stageId of doc.stageOrder) {
    const match = doc.nodes.find(
      (node): node is StageNode => node.kind === 'stage' && node.id === stageId,
    );
    if (match) return match;
  }

  return doc.nodes.find((node): node is StageNode => node.kind === 'stage');
}

function findPreferredKickStageId(doc: PatchDocument, fallbackStageId: string): string {
  const stages = doc.nodes.filter((n): n is StageNode => n.kind === 'stage');
  const active = stages.find((s) => s.id === fallbackStageId);
  if (active && (active.stageKind === 'intro' || active.stageKind === 'main')) {
    return active.id;
  }
  const mainStage = stages.find((s) => s.stageKind === 'main');
  if (mainStage) return mainStage.id;
  const introStage = stages.find((s) => s.stageKind === 'intro');
  if (introStage) return introStage.id;
  return fallbackStageId;
}

export function computeSmartGuide(
  doc: PatchDocument,
  topology: TopologyAnalysis,
): SmartGuideAdvice {
  const activeStage = resolveActiveStage(doc);
  const stageId = activeStage?.id ?? doc.transport.activeStageId;
  const stageLabel = activeStage?.label ?? stageId.toUpperCase();
  const stageKind = activeStage?.stageKind ?? 'main';

  const soundNodes = doc.nodes.filter((node): node is SoundNode => node.kind === 'sound');
  const kickNodes = soundNodes.filter((node) => node.soundType === 'kick');
  const hasAnyKick = kickNodes.length > 0;
  const hasAnyHatOrPerc = soundNodes.some(
    (node) => node.soundType === 'hihat' || node.soundType === 'snare',
  );

  const roles = topology.stageRoles[stageId] ?? new Set();

  // 1. No Kick anywhere in the graph
  if (!hasAnyKick) {
    const targetStageId = findPreferredKickStageId(doc, stageId);
    const targetLabel =
      doc.nodes.find((n): n is StageNode => n.kind === 'stage' && n.id === targetStageId)?.label ??
      stageLabel;
    return {
      stageId,
      stageLabel,
      message: `Start with a heartbeat: drop a Warehouse 909 Kick into ${targetLabel} to anchor your groove.`,
      quickAction: {
        label: `Add 909 Kick to ${targetLabel}`,
        presetId: 'kick-warehouse-909',
        targetStageId,
        kind: 'add-preset',
      },
    };
  }

  // 2. Has Kick, but no Hi-Hat or Perc anywhere
  if (!hasAnyHatOrPerc) {
    return {
      stageId,
      stageLabel,
      message: `Kick is locked in. Add a Berlin Offbeat Hat to ${stageLabel} to bring instant forward motion.`,
      quickAction: {
        label: `Add Offbeat Hat to ${stageLabel}`,
        presetId: 'hat-berlin-offbeat',
        targetStageId: stageId,
        kind: 'add-preset',
      },
    };
  }

  // 3. Active stage is BREAK and Kick (pulse) is wired into it
  const kickIds = new Set(kickNodes.map((k) => k.id));
  const stagePaths = topology.pathsByStage[stageId] ?? [];
  const hasWiredKick = stagePaths.some(
    (path) => path.soundNodeId !== null && kickIds.has(path.soundNodeId),
  );
  if (stageKind === 'break' && (roles.has('pulse') || hasWiredKick)) {
    return {
      stageId,
      stageLabel,
      message: `Drop contrast tip: unplug the Kick from ${stageLabel} so the return into MAIN hits twice as hard.`,
      quickAction: {
        label: `Unplug Kick from ${stageLabel}`,
        targetStageId: stageId,
        kind: 'unplug-kick',
      },
    };
  }

  // 4. Active stage is BUILD and lacks 'tension'
  if (stageKind === 'build' && !roles.has('tension')) {
    return {
      stageId,
      stageLabel,
      message: `${stageLabel} needs rising tension. Wire the Build-Up Tension Kit to push energy toward the drop.`,
      quickAction: {
        label: `Add Build-Up Tension Kit`,
        kitId: 'build-tension',
        targetStageId: stageId,
        kind: 'add-kit',
      },
    };
  }

  // 5. Active stage is MAIN and lacks 'bass'
  if (stageKind === 'main' && !roles.has('bass')) {
    return {
      stageId,
      stageLabel,
      message: `Drums are pumping in ${stageLabel}. Drop in Peak 303 Acid to ignite the low-mid hook.`,
      quickAction: {
        label: `Add Peak 303 Acid to ${stageLabel}`,
        presetId: 'acid-303-peak',
        targetStageId: stageId,
        kind: 'add-preset',
      },
    };
  }

  // 6. Active stage is BREAK and lacks 'space'
  if (stageKind === 'break' && !roles.has('space')) {
    return {
      stageId,
      stageLabel,
      message: `${stageLabel} is ready to breathe. Add the Atmospheric Break Kit for wide warehouse depth.`,
      quickAction: {
        label: `Add Atmospheric Break Kit`,
        kitId: 'atmospheric-break',
        targetStageId: stageId,
        kind: 'add-kit',
      },
    };
  }

  // 7. Active stage is MAIN and lacks 'perc'
  if (stageKind === 'main' && !roles.has('perc')) {
    return {
      stageId,
      stageLabel,
      message: `Sharpen the backbeat in ${stageLabel} with an Industrial 909 Clap for extra warehouse snap.`,
      quickAction: {
        label: `Add 909 Clap to ${stageLabel}`,
        presetId: 'clap-industrial-909',
        targetStageId: stageId,
        kind: 'add-preset',
      },
    };
  }

  // 8. Encouraging performance tip when stage is well balanced
  const hasAcid = soundNodes.some((node) => node.soundType === 'acid303');
  if (hasAcid) {
    return {
      stageId,
      stageLabel,
      message: `${stageLabel} is locked and driving. Ride the Acid Tone knob, hit Inspire for a fresh variation, or switch to FLOW SONG.`,
    };
  }

  return {
    stageId,
    stageLabel,
    message: `${stageLabel} is balanced and hitting hard. Try Inspire on any sound card or switch to FLOW SONG to perform the full set.`,
  };
}
