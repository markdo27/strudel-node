import type { Edge, Node } from '@xyflow/react';
import type { FxNode, MasterNode, SoundNode } from '../../model/schema';
import type { NodeTone } from '../nodes/node-parts';

/** Handle ids: signal cables run out -> in. */
export const HANDLE_OUT = 'out';
export const HANDLE_IN = 'in';

/** `unrouted`: the card reaches no stage, so it stays silent until it is wired in. */
export type SoundCardData = { node: SoundNode; tone: NodeTone; unrouted: boolean };
export type FxCardData = { node: FxNode; tone: NodeTone; shared: boolean; unrouted: boolean };
export type MasterCardData = { node: MasterNode; autoSidechain: boolean };

export type SoundFlowNode = Node<SoundCardData, 'sound'>;
export type FxFlowNode = Node<FxCardData, 'fx'>;
export type MasterFlowNode = Node<MasterCardData, 'master'>;
export type StudioFlowNode = SoundFlowNode | FxFlowNode | MasterFlowNode;

export type CableEdgeData = { active: boolean; hovered: boolean; spliceTarget: boolean };
export type CableFlowEdge = Edge<CableEdgeData, 'cable'>;
export type StudioFlowEdge = CableFlowEdge;
