import type { Edge, Node } from '@xyflow/react';
import type { FxNode, MasterNode, SoundNode, StageNode } from '../../model/schema';
import type { NodeTone } from '../nodes/node-parts';

/** Handle ids. Signal cables run out -> in; the decorative spine runs spine-out -> spine-in. */
export const HANDLE_OUT = 'out';
export const HANDLE_IN = 'in';
export const HANDLE_SPINE_OUT = 'spine-out';
export const HANDLE_SPINE_IN = 'spine-in';

/** `unrouted`: the card reaches no stage, so it stays silent until it is wired in. */
export type SoundCardData = { node: SoundNode; tone: NodeTone; unrouted: boolean };
export type FxCardData = { node: FxNode; tone: NodeTone; shared: boolean; unrouted: boolean };
export type StageCardData = {
  node: StageNode;
  order: number;
  focused: boolean;
  hovered: boolean;
  queued: boolean;
  energy: number;
  presentRoles: readonly string[];
  missingRoles: readonly string[];
};
export type MasterCardData = { node: MasterNode; autoSidechain: boolean };

export type SoundFlowNode = Node<SoundCardData, 'sound'>;
export type FxFlowNode = Node<FxCardData, 'fx'>;
export type StageFlowNode = Node<StageCardData, 'stage'>;
export type MasterFlowNode = Node<MasterCardData, 'master'>;
export type StudioFlowNode = SoundFlowNode | FxFlowNode | StageFlowNode | MasterFlowNode;

export type CableEdgeData = { active: boolean; hovered: boolean; spliceTarget: boolean };
export type CableFlowEdge = Edge<CableEdgeData, 'cable'>;
export type SpineFlowEdge = Edge<Record<string, never>, 'spine'>;
export type StudioFlowEdge = CableFlowEdge | SpineFlowEdge;
