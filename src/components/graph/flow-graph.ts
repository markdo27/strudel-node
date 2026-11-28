import type { PatchDocument, StudioNode } from '../../model/schema';
import type { TopologyAnalysis } from '../../model/topology';
import type { NodeTone } from '../nodes/node-parts';
import { energySegments, stageRolePills } from '../nodes/stage-logic';
import {
  HANDLE_IN,
  HANDLE_OUT,
  HANDLE_SPINE_IN,
  HANDLE_SPINE_OUT,
  type CableFlowEdge,
  type SpineFlowEdge,
  type StudioFlowEdge,
  type StudioFlowNode,
} from './flow-types';
import { buildSpineLinks, collectBranch, type GraphBranch } from './highlight';

export interface NodeSize {
  width: number;
  height: number;
}

export interface FlowGraphInput {
  doc: PatchDocument;
  topology: TopologyAnalysis;
  /** Stage the canvas lights up: the playing stage while playing, else the picked one. */
  focusStageId: string;
  hoveredNodeId: string | null;
  selectedNodeId: string | null;
  /** Every selected card (a box drag picks many). Falls back to `selectedNodeId`. */
  selectedNodeIds?: readonly string[];
  selectedEdgeId: string | null;
  /** Cable an FX card is hovering over while being dragged. */
  spliceEdgeId: string | null;
  /** Stage the engine will jump to at the next boundary. */
  queuedStageId: string | null;
  /** Sizes React Flow measured; carried back so handles keep their bounds. */
  measured: ReadonlyMap<string, NodeSize>;
}

/** Open Deep panels sit above neighbours they overlap. */
const EXPANDED_Z_INDEX = 10;
const ACTIVE_CABLE_Z_INDEX = 1;

const EMPTY_SET: ReadonlySet<string> = new Set<string>();

function hoverBranch(input: FlowGraphInput): GraphBranch {
  if (!input.hoveredNodeId) return { nodeIds: EMPTY_SET, edgeIds: EMPTY_SET };
  return collectBranch(input.doc, input.topology, input.hoveredNodeId);
}

function wiredNodeIds(doc: PatchDocument): ReadonlySet<string> {
  return new Set(doc.edges.flatMap((edge) => [edge.source, edge.target]));
}

/**
 * live: feeds the focused stage. neutral: revealed by hover or selection, or not wired
 * anywhere yet. dim: feeds some other stage.
 */
export function nodeTone(
  nodeId: string,
  focus: ReadonlySet<string>,
  revealed: ReadonlySet<string>,
  wired: ReadonlySet<string>,
): NodeTone {
  if (focus.has(nodeId)) return 'live';
  if (revealed.has(nodeId) || !wired.has(nodeId)) return 'neutral';
  return 'dim';
}

interface NodeContext {
  input: FlowGraphInput;
  focus: ReadonlySet<string>;
  revealed: ReadonlySet<string>;
  wired: ReadonlySet<string>;
  branch: GraphBranch;
  selected: ReadonlySet<string>;
  routed: ReadonlySet<string>;
}

function describeNode(node: StudioNode, ctx: NodeContext): StudioFlowNode {
  const { input } = ctx;
  const base = {
    id: node.id,
    position: node.position,
    selected: ctx.selected.has(node.id),
    measured: input.measured.get(node.id),
  };
  if (node.kind === 'sound') {
    return {
      ...base,
      type: 'sound',
      zIndex: node.expanded ? EXPANDED_Z_INDEX : 0,
      data: { node, tone: nodeTone(node.id, ctx.focus, ctx.revealed, ctx.wired), unrouted: !ctx.routed.has(node.id) },
    };
  }
  if (node.kind === 'fx') {
    return {
      ...base,
      type: 'fx',
      zIndex: 0,
      data: {
        node,
        tone: nodeTone(node.id, ctx.focus, ctx.revealed, ctx.wired),
        shared: input.topology.sharedFxIds.has(node.id),
        unrouted: !ctx.routed.has(node.id),
      },
    };
  }
  if (node.kind === 'stage') {
    const pills = stageRolePills(node.stageKind, input.topology.stageRoles[node.id]);
    return {
      ...base,
      type: 'stage',
      zIndex: 0,
      data: {
        node,
        order: input.doc.stageOrder.indexOf(node.id) + 1,
        focused: node.id === input.focusStageId,
        hovered: node.id === input.hoveredNodeId || ctx.branch.nodeIds.has(node.id),
        queued: node.id === input.queuedStageId && node.id !== input.focusStageId,
        energy: energySegments(input.topology.stageEnergy[node.id]),
        presentRoles: pills.present,
        missingRoles: pills.missing,
      },
    };
  }
  return {
    ...base,
    type: 'master',
    zIndex: 0,
    data: { node, autoSidechain: input.doc.meta.autoSidechain },
  };
}

function selectedSet(input: FlowGraphInput): ReadonlySet<string> {
  if (input.selectedNodeIds && input.selectedNodeIds.length > 0) return new Set(input.selectedNodeIds);
  return input.selectedNodeId ? new Set([input.selectedNodeId]) : EMPTY_SET;
}

/** Sound and FX cards that reach at least one stage, directly or through an FX chain. */
export function routedNodeIds(topology: TopologyAnalysis): ReadonlySet<string> {
  const routed = new Set<string>();
  for (const paths of Object.values(topology.pathsByStage)) {
    for (const path of paths) {
      if (path.soundNodeId) routed.add(path.soundNodeId);
      for (const fxId of path.fxChainIds) routed.add(fxId);
      for (const fxId of path.autoSendFxIds) routed.add(fxId);
    }
  }
  for (const fxIds of Object.values(topology.standaloneFxByStage)) {
    for (const fxId of fxIds) routed.add(fxId);
  }
  return routed;
}

export function buildFlowNodes(input: FlowGraphInput): StudioFlowNode[] {
  const branch = hoverBranch(input);
  const revealed = input.selectedNodeId ? new Set([...branch.nodeIds, input.selectedNodeId]) : branch.nodeIds;
  const ctx: NodeContext = {
    input,
    focus: input.topology.activeNodeIdsForStage(input.focusStageId),
    revealed,
    wired: wiredNodeIds(input.doc),
    branch,
    selected: selectedSet(input),
    routed: routedNodeIds(input.topology),
  };
  return input.doc.nodes.map((node) => describeNode(node, ctx));
}

export function buildFlowEdges(input: FlowGraphInput): StudioFlowEdge[] {
  const active = input.topology.activeEdgeIdsForStage(input.focusStageId);
  const branch = hoverBranch(input);
  const cables = input.doc.edges.map(
    (edge): CableFlowEdge => ({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      sourceHandle: HANDLE_OUT,
      targetHandle: HANDLE_IN,
      type: 'cable',
      selected: edge.id === input.selectedEdgeId,
      zIndex: active.has(edge.id) ? ACTIVE_CABLE_Z_INDEX : 0,
      data: {
        active: active.has(edge.id),
        hovered: branch.edgeIds.has(edge.id),
        spliceTarget: edge.id === input.spliceEdgeId,
      },
    }),
  );
  const spine = buildSpineLinks(input.doc).map(
    (link): SpineFlowEdge => ({
      id: link.id,
      source: link.source,
      target: link.target,
      sourceHandle: HANDLE_SPINE_OUT,
      targetHandle: HANDLE_SPINE_IN,
      type: 'spine',
      selectable: false,
      focusable: false,
      deletable: false,
      data: {},
    }),
  );
  return [...spine, ...cables];
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => item === b[index]);
  }
  return false;
}

/** Equal when every own field matches by identity; arrays match element by element. */
export function shallowEqualRecord(a: object | undefined, b: object | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const aRecord = a as Record<string, unknown>;
  const bRecord = b as Record<string, unknown>;
  const aKeys = Object.keys(aRecord);
  if (aKeys.length !== Object.keys(bRecord).length) return false;
  return aKeys.every((key) => key in bRecord && sameValue(aRecord[key], bRecord[key]));
}

function sameSize(a: NodeSize | undefined, b: NodeSize | undefined): boolean {
  if (a === b) return true;
  return !!a && !!b && a.width === b.width && a.height === b.height;
}

function sameFlowItem(prev: StudioFlowNode | StudioFlowEdge, next: StudioFlowNode | StudioFlowEdge): boolean {
  const { data: prevData, measured: prevMeasured, position: prevPosition, ...prevRest } = prev as Record<string, unknown>;
  const { data: nextData, measured: nextMeasured, position: nextPosition, ...nextRest } = next as Record<string, unknown>;
  const prevPoint = prevPosition as { x: number; y: number } | undefined;
  const nextPoint = nextPosition as { x: number; y: number } | undefined;
  const samePosition = prevPoint === nextPoint || (!!prevPoint && !!nextPoint && prevPoint.x === nextPoint.x && prevPoint.y === nextPoint.y);
  return (
    samePosition &&
    sameSize(prevMeasured as NodeSize | undefined, nextMeasured as NodeSize | undefined) &&
    shallowEqualRecord(prevData as object | undefined, nextData as object | undefined) &&
    shallowEqualRecord(prevRest, nextRest)
  );
}

/**
 * Hands back the previous object for every item that did not change, so React Flow and the
 * memoised cards skip work. Only cards whose data really changed re-render.
 */
export function reuseUnchanged<T extends StudioFlowNode | StudioFlowEdge>(
  previous: ReadonlyMap<string, T>,
  next: readonly T[],
): T[] {
  return next.map((item) => {
    const old = previous.get(item.id);
    return old && sameFlowItem(old, item) ? old : item;
  });
}
