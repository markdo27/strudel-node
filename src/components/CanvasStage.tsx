import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import {
  Background,
  BackgroundVariant,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  SelectionMode,
  useReactFlow,
  type Connection,
  type EdgeChange,
  type EdgeTypes,
  type NodeChange,
  type NodeTypes,
  type OnConnectEnd,
} from '@xyflow/react';
import { liveEngine } from '../audio/live-engine';
import { usePatchStore } from '../store/usePatchStore';
import { AddStagePanel } from './AddStagePanel';
import { SignalCableEdge } from './edges/SignalCableEdge';
import { SpineLinkEdge } from './edges/SpineLinkEdge';
import { useDeleteShortcut, useFxSpliceDrag, useMeasuredSizes, useStableTopology } from './graph/canvas-hooks';
import type { StudioFlowEdge, StudioFlowNode } from './graph/flow-types';
import { resolveFocusStageId } from './graph/highlight';
import { usePresetDrop } from './graph/preset-drop';
import { useDeepPanelPush } from './graph/useDeepPanelPush';
import { useFlowGraph } from './graph/useFlowGraph';
import { CanvasNotices, LaneLegend, useWiringFrom } from './graph/CanvasOverlays';
import { sameSelection, selectedIdsOf } from '../store/selection';
import { isControlTarget, releaseFocusAfterPointerClick } from './keyboard';
import { FxNodeCard } from './nodes/FxNodeCard';
import { MasterNodeCard } from './nodes/MasterNodeCard';
import { SoundNodeCard } from './nodes/SoundNodeCard';
import { StageNodeCard } from './nodes/StageNodeCard';
import { StudioFooter } from './StudioFooter';
import { CANVAS_LABELS } from './ui-labels';
import { useTransportSnapshot } from './visual-bus';

const NODE_TYPES: NodeTypes = {
  sound: SoundNodeCard,
  fx: FxNodeCard,
  stage: StageNodeCard,
  master: MasterNodeCard,
};

const EDGE_TYPES: EdgeTypes = {
  cable: SignalCableEdge,
  spine: SpineLinkEdge,
};

/** Keeps the top strip free for the lane legend so it never sits on a card. */
const LEGEND_CLEARANCE = '122px' as const;
const FIT_VIEW_OPTIONS = { padding: { top: LEGEND_CLEARANCE, x: 0.06, bottom: 0.06 }, maxZoom: 1 };
const MIN_ZOOM = 0.3;
const MAX_ZOOM = 1.6;
const BACKGROUND_GAP = 20;
const BACKGROUND_DOT = '#24242b';
const FIT_VIEW_DURATION_MS = 220;
/** Middle and right mouse buttons pan; a left drag on empty canvas draws a selection box. */
const PAN_BUTTONS = [1, 2];

function suppressContextMenu(event: ReactMouseEvent | MouseEvent): void {
  event.preventDefault();
}

function eventPoint(event: MouseEvent | TouchEvent): { x: number; y: number } | null {
  if ('changedTouches' in event) {
    const touch = event.changedTouches[0];
    return touch ? { x: touch.clientX, y: touch.clientY } : null;
  }
  return { x: event.clientX, y: event.clientY };
}

function nodeIdAtPoint(point: { x: number; y: number }): string | null {
  const element = document.elementFromPoint(point.x, point.y);
  return element?.closest('.react-flow__node')?.getAttribute('data-id') ?? null;
}

/** A cable dropped on a card body (not exactly on a port) still connects. */
const onConnectEnd: OnConnectEnd = (event, state) => {
  if (state.isValid === true || !state.fromNode) return;
  const point = eventPoint(event);
  const toId = point ? nodeIdAtPoint(point) : null;
  const fromId = state.fromNode.id;
  if (!toId || toId === fromId) return;
  const fromSource = state.fromHandle?.type !== 'target';
  const store = usePatchStore.getState();
  if (fromSource) store.connectEdge(fromId, toId);
  else store.connectEdge(toId, fromId);
};

function onConnect(connection: Connection): void {
  usePatchStore.getState().connectEdge(connection.source, connection.target);
}

function useStageJump(): (event: ReactMouseEvent, node: StudioFlowNode) => void {
  return useCallback((event, node) => {
    if (node.type !== 'stage') return;
    // Clicks on a card's own controls should not also jump to that stage.
    if (isControlTarget(event.target)) return;
    usePatchStore.getState().setActiveStage(node.id);
    if (liveEngine.isPlaying()) liveEngine.queueStage(node.id);
  }, []);
}

/** Re-frame the canvas whenever a different rig is loaded. */
function useRefitOnRigChange(rigName: string): void {
  const { fitView } = useReactFlow();
  const firstName = useRef(rigName);
  useEffect(() => {
    if (rigName === firstName.current) return;
    firstName.current = rigName;
    void fitView({ ...FIT_VIEW_OPTIONS, duration: FIT_VIEW_DURATION_MS });
  }, [fitView, rigName]);
}

function FitViewButton() {
  const { fitView } = useReactFlow();
  return (
    <button
      type="button"
      className="btn"
      title={CANVAS_LABELS.fitViewTitle}
      onClick={(event) => {
        void fitView({ ...FIT_VIEW_OPTIONS, duration: FIT_VIEW_DURATION_MS });
        releaseFocusAfterPointerClick(event);
      }}
    >
      {CANVAS_LABELS.fitView}
    </button>
  );
}

function CanvasStageInner() {
  const doc = usePatchStore((s) => s.doc);
  const hoveredNodeId = usePatchStore((s) => s.hoveredNodeId);
  const selectedNodeId = usePatchStore((s) => s.selectedNodeId);
  const selectedNodeIds = usePatchStore((s) => s.selectedNodeIds);
  const wiringFrom = useWiringFrom();
  const snapshot = useTransportSnapshot();
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [measured, applyDimensions] = useMeasuredSizes();
  const topology = useStableTopology(doc);
  const focusStageId = resolveFocusStageId(snapshot.playing, snapshot.currentStageId, doc.transport.activeStageId);
  const { spliceEdgeId, onNodeDrag, onNodeDragStop } = useFxSpliceDrag(measured);
  const { onDragOver, onDrop } = usePresetDrop(measured, focusStageId);
  const clearEdge = useCallback(() => setSelectedEdgeId(null), []);
  useDeleteShortcut(selectedEdgeId, clearEdge);
  useRefitOnRigChange(doc.meta.name);
  useDeepPanelPush(doc, measured);
  const onNodeClick = useStageJump();

  const { nodes, edges } = useFlowGraph({
    doc,
    topology,
    focusStageId,
    hoveredNodeId,
    selectedNodeId,
    selectedNodeIds,
    selectedEdgeId,
    spliceEdgeId,
    queuedStageId: snapshot.pendingStageId,
    measured,
  });

  const onNodesChange = useCallback(
    (changes: NodeChange<StudioFlowNode>[]) => {
      applyDimensions(changes);
      const store = usePatchStore.getState();
      const current = selectedIdsOf(store);
      const next = new Set(current);
      for (const change of changes) {
        if (change.type === 'position' && change.position) store.moveNode(change.id, change.position);
        if (change.type === 'select') {
          if (change.selected) next.add(change.id);
          else next.delete(change.id);
        }
      }
      const nextIds = [...next];
      if (!sameSelection(nextIds, current)) store.setSelectedNodes(nextIds);
    },
    [applyDimensions],
  );

  const onEdgesChange = useCallback((changes: EdgeChange<StudioFlowEdge>[]) => {
    setSelectedEdgeId((current) =>
      changes.reduce<string | null>((next, change) => {
        if (change.type !== 'select') return next;
        if (change.selected) return change.id;
        return next === change.id ? null : next;
      }, current),
    );
  }, []);

  const onNodeMouseEnter = useCallback((_event: ReactMouseEvent, node: StudioFlowNode) => {
    usePatchStore.getState().setHoveredNode(node.id);
  }, []);
  const onNodeMouseLeave = useCallback(() => {
    usePatchStore.getState().setHoveredNode(null);
  }, []);
  const onPaneClick = useCallback(() => {
    const store = usePatchStore.getState();
    if (store.selectedNodeIds.length > 0) store.setSelectedNodes([]);
    setSelectedEdgeId(null);
  }, []);

  const className = ['studio-canvas', snapshot.playing ? 'is-playing' : '', spliceEdgeId ? 'is-splicing' : '',
    wiringFrom ? `is-wiring wiring-from-${wiringFrom}` : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={className} onDragOver={onDragOver} onDrop={onDrop}>
      <ReactFlow<StudioFlowNode, StudioFlowEdge>
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        edgeTypes={EDGE_TYPES}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onConnectEnd={onConnectEnd}
        onNodeClick={onNodeClick}
        onNodeDrag={onNodeDrag}
        onNodeDragStop={onNodeDragStop}
        onNodeMouseEnter={onNodeMouseEnter}
        onNodeMouseLeave={onNodeMouseLeave}
        onPaneClick={onPaneClick}
        onPaneContextMenu={suppressContextMenu}
        selectionOnDrag
        panOnDrag={PAN_BUTTONS}
        panOnScroll
        selectionMode={SelectionMode.Partial}
        fitView
        fitViewOptions={FIT_VIEW_OPTIONS}
        minZoom={MIN_ZOOM}
        maxZoom={MAX_ZOOM}
        deleteKeyCode={null}
        panActivationKeyCode={null}
        selectionKeyCode={null}
        multiSelectionKeyCode="Shift"
        colorMode="dark"
      >
        <Background variant={BackgroundVariant.Dots} gap={BACKGROUND_GAP} color={BACKGROUND_DOT} />
        <Panel position="top-right" className="canvas-tools">
          <AddStagePanel />
          <FitViewButton />
        </Panel>
        <LaneLegend />
        <CanvasNotices wiringFrom={wiringFrom} />
        <Panel position="bottom-left">
          <StudioFooter />
        </Panel>
      </ReactFlow>
    </div>
  );
}

/** The Stage Collector Graph: sounds -> FX -> stages -> master, with only the live set lit. */
export function CanvasStage() {
  return (
    <ReactFlowProvider>
      <CanvasStageInner />
    </ReactFlowProvider>
  );
}

export default CanvasStage;
