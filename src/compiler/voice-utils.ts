// SPDX-License-Identifier: AGPL-3.0-or-later

import type { SoundNode } from '../model/schema';

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function clampInt(value: number, min: number, max: number): number {
  return Math.round(clamp(value, min, max));
}

export function fmt(value: number, decimals = 3): string {
  const safe = Number.isFinite(value) ? value : 0;
  const rounded = Number(safe.toFixed(decimals));
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

export function quoteSingle(value: string): string {
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

/** Below this the swing amount is treated as straight time. */
const MIN_SWING = 0.005;

/**
 * 16th-note swing. `swingBy(x, 8)` cuts each bar into eight 8th notes and delays the second
 * 16th of each by x/2 of an 8th, which is x times one 16th (x/16 of a cycle). The stored 0..1
 * amount keeps its meaning: 0 is straight, 0.12 is about MPC 56%, 0.33 is a triplet shuffle
 * (MPC 66%). On-beat 16ths never move, so a four-to-the-floor kick stays put.
 */
export function sixteenthSwing(amount: number): string {
  const swingAmt = clamp(amount, 0, 1);
  return swingAmt > MIN_SWING ? `.swingBy(${fmt(swingAmt)}, 8)` : '';
}

/**
 * Swing, the node tag and the orbit. The `_nodeId` tag lets the engine meter each sound; the
 * readable CODE panel leaves it out (`tagNode` false), and the engine then finds the sound by
 * its orbit, which is unique per sound.
 */
export function wrapWithNodeMeta(
  expr: string,
  node: SoundNode,
  applySwing: boolean,
  swing: number,
  tagNode = true,
): string {
  const swingChain = applySwing ? sixteenthSwing(swing) : '';
  const orbitId = Math.max(0, Math.round(Number.isFinite(node.orbitId) ? node.orbitId : 0));
  const tag = tagNode ? `.set({ _nodeId: ${quoteSingle(node.id)} })` : '';
  return `${expr}${swingChain}${tag}.orbit(${orbitId})`;
}

/** True when a step grid has no hit at all. */
export function isEmptyGrid(steps: unknown): boolean {
  return !Array.isArray(steps) || steps.length === 0 || steps.every((v) => !(typeof v === 'number' && v > 0));
}
