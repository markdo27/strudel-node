import type { Edge, Node } from '@xyflow/react';
import type { FxNode, MasterNode, SoundNode } from '../../model/schema';
import type { NodeTone } from '../nodes/node-parts';

/** Handle ids: signal cables run out -> in. */
export const HANDLE_OUT = 'out';
export const HANDLE_IN = 'in';

/**
 * `unrouted`: the card reaches no stage, so it stays silent until it is wired in.
 * `absentFrom`: display name of the part being heard when this card plays in other parts only.
 */
export type SoundCardData = { node: SoundNode; tone: NodeTone; unrouted: boolean; absentFrom: string | null };
export type FxCardData = { node: FxNode; tone: NodeTone; shared: boolean; unrouted: boolean; absentFrom: string | null };
export type MasterCardData = { node: MasterNode; autoSidechain: boolean };

export type SoundFlowNode = Node<SoundCardData, 'sound'>;
export type FxFlowNode = Node<FxCardData, 'fx'>;
export type MasterFlowNode = Node<MasterCardData, 'master'>;
export type StudioFlowNode = SoundFlowNode | FxFlowNode | MasterFlowNode;

/** `virtual`: a display-only cable into MASTER OUT (see master-cables.ts); never saved. */
export type CableEdgeData = { active: boolean; hovered: boolean; spliceTarget: boolean; virtual?: boolean };
export type CableFlowEdge = Edge<CableEdgeData, 'cable'>;
export type StudioFlowEdge = CableFlowEdge;
