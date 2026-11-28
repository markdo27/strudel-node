import type {
  Acid303SoundNode,
  Acid303Step,
  DarkPadParams,
  DarkPadSoundNode,
  HiHatSoundNode,
  KickSoundNode,
  SnareSoundNode,
  SoundNode,
  SubBassParams,
  SubBassSoundNode,
  SubBassStep,
} from '../model/schema';

const ACID_DEGREES: readonly number[] = [0, 2, 3, 4, 6, 7];
const SUB_DEGREES: readonly number[] = [0, 0, 2, 4, 6];
const SUB_GROOVES: readonly SubBassParams['groove'][] = ['offbeat', 'rolling16', 'hypnotic'];
const PAD_MODES: readonly DarkPadParams['mode'][] = ['drone', 'dubChord', 'warehouseStab'];
const PAD_PROGRESSIONS: readonly DarkPadParams['progressionId'][] = [
  'fm9_drone',
  'dub_minor',
  'dub_m9',
  'berlin_tension',
  'hypnotic_fifth',
];

function unitRand(rng: () => number): number {
  const raw = rng();
  if (!Number.isFinite(raw)) return 0.5;
  return Math.min(0.999999, Math.max(0, raw));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function nudge(value: number, min: number, max: number, span: number, rng: () => number): number {
  const delta = (unitRand(rng) * 2 - 1) * span;
  return round2(clamp(value + delta, min, max));
}

function pick<T>(items: readonly T[], rng: () => number): T {
  const idx = Math.floor(unitRand(rng) * items.length);
  return items[idx];
}

function pickDifferent<T>(items: readonly T[], current: T, rng: () => number): T {
  const candidates = items.filter((item) => item !== current);
  if (candidates.length === 0) return current;
  return pick(candidates, rng);
}

function mutateKick(node: KickSoundNode, rng: () => number): KickSoundNode {
  const steps = Array.from({ length: 16 }, () => 0);
  // Strong four-on-the-floor anchor on steps 0, 4, 8, 12
  steps[0] = 1;
  steps[4] = 1;
  steps[8] = 1;
  steps[12] = 1;

  // Occasional driving ghost hit on step 14 or 15 (or 11)
  const ghostRoll = unitRand(rng);
  if (ghostRoll > 0.65) {
    steps[14] = 0.5;
  } else if (ghostRoll > 0.38) {
    steps[15] = 0.5;
  } else if (ghostRoll < 0.15) {
    steps[11] = 0.5;
  }

  return {
    ...node,
    params: {
      ...node.params,
      punch: nudge(node.params.punch, 0.2, 0.9, 0.18, rng),
      rumble: nudge(node.params.rumble, 0.2, 0.9, 0.2, rng),
      drive: nudge(node.params.drive, 0.2, 0.9, 0.2, rng),
      subBlend: nudge(node.params.subBlend, 0.2, 0.9, 0.15, rng),
      subDecay: nudge(node.params.subDecay, 0.2, 0.85, 0.14, rng),
      pitchPunch: nudge(node.params.pitchPunch, 0.2, 0.9, 0.16, rng),
      rumbleTone: nudge(node.params.rumbleTone, 0.15, 0.85, 0.14, rng),
      steps,
    },
  };
}

function mutateHiHat(node: HiHatSoundNode, rng: () => number): HiHatSoundNode {
  const euclideanEnabled = unitRand(rng) > 0.45;
  const euclideanHits = 5 + Math.floor(unitRand(rng) * 9); // 5..13
  const euclideanRotate = Math.floor(unitRand(rng) * 4);

  const steps = Array.from({ length: 16 }, (_, idx) => {
    const isOffbeat = idx % 4 === 2;
    if (isOffbeat) {
      return unitRand(rng) > 0.15 ? 2 : 1;
    }
    if (idx % 2 === 1) {
      return unitRand(rng) > 0.4 ? 1 : 0;
    }
    return unitRand(rng) > 0.68 ? 1 : 0;
  });

  if (!steps.some((v) => v > 0)) {
    steps[2] = 2;
    steps[6] = 2;
    steps[10] = 2;
    steps[14] = 2;
  }

  return {
    ...node,
    params: {
      ...node.params,
      openness: nudge(node.params.openness, 0.2, 0.92, 0.2, rng),
      movement: nudge(node.params.movement, 0.2, 0.92, 0.2, rng),
      brightness: nudge(node.params.brightness, 0.2, 0.92, 0.18, rng),
      closedOpenBlend: nudge(node.params.closedOpenBlend, 0.15, 0.85, 0.18, rng),
      euclideanEnabled,
      euclideanHits,
      euclideanSteps: 16,
      euclideanRotate,
      stereoDrift: nudge(node.params.stereoDrift, 0.1, 0.8, 0.18, rng),
      hpTrim: nudge(node.params.hpTrim, 0.15, 0.75, 0.14, rng),
      steps,
    },
  };
}

function mutateSnare(node: SnareSoundNode, rng: () => number): SnareSoundNode {
  const steps = Array.from({ length: 16 }, () => 0);
  // Anchor beats 2 and 4
  steps[4] = 2;
  steps[12] = 2;

  const syncopatedPool = [2, 7, 9, 10, 14, 15];
  for (const idx of syncopatedPool) {
    if (unitRand(rng) > 0.62) {
      steps[idx] = 1;
    }
  }

  return {
    ...node,
    params: {
      ...node.params,
      snap: nudge(node.params.snap, 0.15, 0.9, 0.18, rng),
      space: nudge(node.params.space, 0.15, 0.9, 0.2, rng),
      fill: nudge(node.params.fill, 0.15, 0.9, 0.22, rng),
      bpTone: nudge(node.params.bpTone, 0.2, 0.85, 0.16, rng),
      pitch: nudge(node.params.pitch, 0.25, 0.8, 0.16, rng),
      steps,
    },
  };
}

function mutateAcid303(node: Acid303SoundNode, rng: () => number): Acid303SoundNode {
  const steps: Acid303Step[] = Array.from({ length: 16 }, (_, idx) => {
    const isDownbeat = idx % 4 === 0;
    const active = isDownbeat ? unitRand(rng) > 0.2 : unitRand(rng) > 0.45;
    const degree = isDownbeat && unitRand(rng) > 0.4 ? 0 : pick(ACID_DEGREES, rng);
    const accent = active && (isDownbeat ? unitRand(rng) > 0.35 : unitRand(rng) > 0.7);
    const slide = active && unitRand(rng) > 0.65;
    return { active, degree, accent, slide };
  });

  // Guarantee at least 5 active steps
  const anchorSteps = [0, 3, 6, 10, 12];
  let activeCount = steps.filter((s) => s.active).length;
  for (const idx of anchorSteps) {
    if (activeCount >= 5) break;
    if (!steps[idx].active) {
      steps[idx] = {
        active: true,
        degree: idx === 0 ? 0 : pick(ACID_DEGREES, rng),
        accent: idx === 0 || idx === 12,
        slide: idx === 3,
      };
      activeCount++;
    }
  }

  return {
    ...node,
    params: {
      ...node.params,
      tone: nudge(node.params.tone, 0.25, 0.9, 0.2, rng),
      bite: nudge(node.params.bite, 0.25, 0.9, 0.2, rng),
      drive: nudge(node.params.drive, 0.25, 0.9, 0.18, rng),
      envDepth: nudge(node.params.envDepth, 0.25, 0.9, 0.18, rng),
      decay: nudge(node.params.decay, 0.2, 0.85, 0.16, rng),
      slideDensity: nudge(node.params.slideDensity, 0.15, 0.85, 0.18, rng),
      duckDepth: nudge(node.params.duckDepth, 0.25, 0.85, 0.14, rng),
      steps,
    },
  };
}

function mutateSubBass(node: SubBassSoundNode, rng: () => number): SubBassSoundNode {
  const nextGroove = pickDifferent(SUB_GROOVES, node.params.groove, rng);
  const length = node.params.steps.length >= 16 ? 16 : 8;

  const steps: SubBassStep[] = Array.from({ length }, (_, idx) => {
    let active = false;
    if (nextGroove === 'offbeat') {
      active = length === 16 ? idx % 4 === 2 : idx % 2 === 1;
    } else if (nextGroove === 'rolling16') {
      active = length === 16 ? idx % 4 !== 0 : idx % 2 === 1 || unitRand(rng) > 0.5;
    } else {
      active = idx % 2 === 0 && unitRand(rng) > 0.35;
    }
    const degree = idx === 0 ? 0 : pick(SUB_DEGREES, rng);
    return { active, degree };
  });

  if (!steps.some((s) => s.active)) {
    steps[1] = { active: true, degree: 0 };
    steps[Math.min(5, length - 1)] = { active: true, degree: 2 };
  }

  return {
    ...node,
    params: {
      ...node.params,
      groove: nextGroove,
      weight: nudge(node.params.weight, 0.25, 0.9, 0.16, rng),
      tone: nudge(node.params.tone, 0.25, 0.9, 0.2, rng),
      duck: nudge(node.params.duck, 0.25, 0.9, 0.16, rng),
      subSawBlend: nudge(node.params.subSawBlend, 0.15, 0.85, 0.18, rng),
      decay: nudge(node.params.decay, 0.2, 0.85, 0.16, rng),
      steps,
    },
  };
}

function mutateDarkPad(node: DarkPadSoundNode, rng: () => number): DarkPadSoundNode {
  const rotateMode = unitRand(rng) > 0.45;
  const mode = rotateMode
    ? pickDifferent(PAD_MODES, node.params.mode, rng)
    : node.params.mode;
  const progressionId = rotateMode
    ? node.params.progressionId
    : pickDifferent(PAD_PROGRESSIONS, node.params.progressionId, rng);

  const stabHits = mode === 'drone' ? 1 : 2 + Math.floor(unitRand(rng) * 3);

  return {
    ...node,
    params: {
      ...node.params,
      mode,
      progressionId,
      darkness: nudge(node.params.darkness, 0.25, 0.92, 0.18, rng),
      space: nudge(node.params.space, 0.25, 0.92, 0.18, rng),
      motion: nudge(node.params.motion, 0.25, 0.92, 0.2, rng),
      attack: nudge(node.params.attack, 0.08, 0.75, 0.16, rng),
      release: nudge(node.params.release, 0.25, 0.9, 0.16, rng),
      stabHits,
      detune: nudge(node.params.detune, 0.15, 0.75, 0.16, rng),
      hpTrim: nudge(node.params.hpTrim, 0.15, 0.7, 0.14, rng),
      duckDepth: nudge(node.params.duckDepth, 0.2, 0.8, 0.15, rng),
    },
  };
}

export function mutateSoundNode(
  node: SoundNode,
  rng: () => number = Math.random,
): SoundNode {
  switch (node.soundType) {
    case 'kick':
      return mutateKick(node, rng);
    case 'hihat':
      return mutateHiHat(node, rng);
    case 'snare':
      return mutateSnare(node, rng);
    case 'acid303':
      return mutateAcid303(node, rng);
    case 'subBass':
      return mutateSubBass(node, rng);
    case 'darkPad':
      return mutateDarkPad(node, rng);
  }
}
