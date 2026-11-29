// Shared shapes and builders for every preset file, so new preset lists stay small and typed.
import type {
  Acid303Params,
  Acid303Step,
  DarkPadParams,
  FxNode,
  FxNodeType,
  HiHatParams,
  KickParams,
  MusicalRole,
  SnareParams,
  SoundNode,
  SoundNodeType,
  SubBassParams,
  SubBassStep,
} from '../model/schema';
import { SOUND_TYPE_TO_ROLE } from '../model/schema';

export type TechnoVibe = 'warehouse' | 'acid' | 'minimal' | 'industrial';

export interface SoundPresetDef {
  id: string;
  kind: 'sound';
  soundType: SoundNodeType;
  role: MusicalRole;
  vibe: TechnoVibe;
  name: string;
  description: string;
  params: SoundNode['params'];
}

export interface FxPresetDef {
  id: string;
  kind: 'fx';
  fxType: FxNodeType;
  vibe: TechnoVibe;
  name: string;
  description: string;
  params: FxNode['params'];
}

export type NodePresetDef = SoundPresetDef | FxPresetDef;

export function makeAcidSteps(
  pattern: readonly { step: number; degree: number; accent?: boolean; slide?: boolean }[],
): Acid303Step[] {
  const byStep = new Map(pattern.map((item) => [item.step, item]));
  return Array.from({ length: 16 }, (_, idx) => {
    const entry = byStep.get(idx);
    if (!entry) {
      return { active: false, degree: 0, accent: false, slide: false };
    }
    return {
      active: true,
      degree: entry.degree,
      accent: Boolean(entry.accent),
      slide: Boolean(entry.slide),
    };
  });
}

export function makeSubSteps(
  activeMap: readonly { step: number; degree: number }[],
): SubBassStep[] {
  const byStep = new Map(activeMap.map((item) => [item.step, item.degree]));
  return Array.from({ length: 16 }, (_, idx) => {
    const deg = byStep.get(idx);
    return {
      active: deg !== undefined,
      degree: deg ?? 0,
    };
  });
}

export function kickPreset(
  id: string,
  vibe: TechnoVibe,
  name: string,
  description: string,
  params: KickParams,
): SoundPresetDef {
  return { id, kind: 'sound', soundType: 'kick', role: SOUND_TYPE_TO_ROLE.kick, vibe, name, description, params };
}

export function hatPreset(
  id: string,
  vibe: TechnoVibe,
  name: string,
  description: string,
  params: HiHatParams,
): SoundPresetDef {
  return { id, kind: 'sound', soundType: 'hihat', role: SOUND_TYPE_TO_ROLE.hihat, vibe, name, description, params };
}

export function snarePreset(
  id: string,
  vibe: TechnoVibe,
  name: string,
  description: string,
  params: SnareParams,
): SoundPresetDef {
  return { id, kind: 'sound', soundType: 'snare', role: SOUND_TYPE_TO_ROLE.snare, vibe, name, description, params };
}

export function acidPreset(
  id: string,
  vibe: TechnoVibe,
  name: string,
  description: string,
  params: Acid303Params,
): SoundPresetDef {
  return { id, kind: 'sound', soundType: 'acid303', role: SOUND_TYPE_TO_ROLE.acid303, vibe, name, description, params };
}

export function subPreset(
  id: string,
  vibe: TechnoVibe,
  name: string,
  description: string,
  params: SubBassParams,
): SoundPresetDef {
  return { id, kind: 'sound', soundType: 'subBass', role: SOUND_TYPE_TO_ROLE.subBass, vibe, name, description, params };
}

export function padPreset(
  id: string,
  vibe: TechnoVibe,
  name: string,
  description: string,
  params: DarkPadParams,
): SoundPresetDef {
  return { id, kind: 'sound', soundType: 'darkPad', role: SOUND_TYPE_TO_ROLE.darkPad, vibe, name, description, params };
}

export function fxPreset<T extends FxNodeType>(
  id: string,
  fxType: T,
  vibe: TechnoVibe,
  name: string,
  description: string,
  params: Extract<FxNode, { fxType: T }>['params'],
): FxPresetDef {
  return { id, kind: 'fx', fxType, vibe, name, description, params };
}
