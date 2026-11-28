import { create } from 'zustand';
import {
  validatePatchDocument,
  type FxNode,
  type NodePosition,
  type PatchDocument,
  type PatchMeta,
  type SoundNode,
  type StageBars,
  type StageKind,
  type StageNode,
  type StudioEdge,
  type StudioNode,
  type TransportConfig,
} from '../model/schema';
import { planExistingFxSplice } from '../model/splice-plan';
import { clampBpm } from '../model/tempo';
import { clampSoundLevel } from '../model/sound-level';
import { setCellTaps } from '../model/arrangement';
import { routeStagesThroughFx } from '../model/fx-insert';
import { canConnect } from '../model/topology';
import { mutateSoundNode } from '../presets/inspire';
import { getPresetById, type FxPresetDef, type SoundPresetDef } from '../presets/sound-presets';
import { STARTER_RIGS } from '../presets/starter-rigs';
import { TRANSITION_KITS } from '../presets/transition-kits';
import { removeNodesFromDoc } from './bulk-remove';
import { keepStagesAfterRemoval } from '../model/stage-reach';
import { markDocumentLoad, pushHistory, redoState, undoState } from './history';
import { dropFromSelection, selectMany, selectOnly } from './selection';
import { buildNewSongDocument, NEW_SONG_LABELS } from './new-song';

/** The blank five-part starter set, kept for the starter list. "New empty song" builds its own doc. */
export const NEW_CANVAS_RIG_ID = 'empty-guided';

export { MAX_UNDO_HISTORY } from './history';

export interface StudioToast {
  id: number;
  kind: 'info' | 'warn' | 'error';
  text: string;
}

export interface PatchStoreState {
  doc: PatchDocument;
  past: PatchDocument[];
  future: PatchDocument[];
  selectedNodeId: string | null;
  /** Every selected card; a box drag can pick many. */
  selectedNodeIds: string[];
  hoveredNodeId: string | null;
  toast: StudioToast | null;
  /** Goes up whenever a whole document replaces the current one (starter set, file, or undo/redo across one). */
  documentLoads: number;

  loadRig: (rigId: string) => void;
  loadDocument: (doc: PatchDocument, recordHistory?: boolean) => void;
  updateMeta: (partial: Partial<PatchMeta>, recordHistory?: boolean) => void;
  setPlayMode: (mode: 'loop' | 'flow') => void;
  setActiveStage: (stageId: string) => void;
  setQuantize: (partial: Partial<Pick<TransportConfig, 'stageQuantize' | 'editQuantize'>>) => void;

  addSoundFromPreset: (
    presetId: string,
    targetStageId?: string,
    position?: NodePosition,
  ) => string | null;
  addFxFromPreset: (
    presetId: string,
    targetStageId?: string,
    position?: NodePosition,
  ) => string | null;
  /** With an anchor, the kit's cards line up to the right of that point (a canvas drop). */
  addTransitionKit: (kitId: string, targetStageId: string, anchor?: NodePosition) => string[];
  spliceFxOntoEdge: (edgeId: string, fxPresetId: string) => string | null;
  /** Drops a free FX card already on the canvas into a cable. One undo step; cards untouched. */
  spliceExistingFx: (edgeId: string, fxId: string) => boolean;

  updateNodeParams: (
    nodeId: string,
    paramPatch: Record<string, unknown>,
    recordHistory?: boolean,
  ) => void;
  updateNodeLabel: (nodeId: string, label: string) => void;
  applySoundPresetToNode: (nodeId: string, presetId: string) => void;
  moveNode: (nodeId: string, position: NodePosition) => void;
  toggleNodeExpanded: (nodeId: string) => void;
  /** Per-sound fader in dB (-24..+6, clamped, 0.1 dB steps). Pass recordHistory=false while dragging. */
  setSoundLevel: (nodeId: string, db: number, recordHistory?: boolean) => void;
  toggleNodeMute: (nodeId: string) => void;
  toggleNodeSolo: (nodeId: string) => void;
  toggleFxBypass: (nodeId: string) => void;
  inspireNode: (nodeId: string, rng?: () => number) => void;

  /** With `keepStages`, an FX that plays nowhere takes over the stages the source played in. */
  connectEdge: (source: string, target: string, options?: { keepStages?: boolean }) => boolean;
  /** New FX card right after a sound or FX card; it plays wherever that card played. One undo step. */
  attachFxFromPreset: (afterId: string, fxPresetId: string) => string | null;
  removeEdge: (edgeId: string) => void;
  removeNode: (nodeId: string) => void;
  /** Removes many cards as one undo step. Master and the last stage always stay. */
  removeNodes: (nodeIds: readonly string[]) => void;
  /** Opens a blank canvas (five empty stages). Undo brings the previous set back. */
  newProject: () => void;
  unplugKickFromStage: (stageId: string) => void;

  addStage: (name: string, kind: StageKind, bars: StageBars) => string;
  reorderStages: (stageOrder: string[]) => void;
  updateStageBars: (stageId: string, bars: StageBars) => void;
  /** TRACKS grid: exactly these versions of a row play in the stage. One undo step. */
  setTrackCell: (rowId: string, stageId: string, tapIds: readonly string[]) => void;

  setSelectedNode: (nodeId: string | null) => void;
  setSelectedNodes: (nodeIds: readonly string[]) => void;
  setHoveredNode: (nodeId: string | null) => void;
  showToast: (kind: StudioToast['kind'], text: string) => void;
  clearToast: () => void;

  undo: () => void;
  redo: () => void;
}

let idCounter = 1;
let toastCounter = 1;

function nextUniqueNodeId(prefix: string, nodes: readonly StudioNode[]): string {
  const existing = new Set(nodes.map((n) => n.id));
  let candidate = `${prefix}-${idCounter++}`;
  while (existing.has(candidate)) {
    candidate = `${prefix}-${idCounter++}`;
  }
  return candidate;
}

function nextUniqueEdgeId(edges: readonly StudioEdge[]): string {
  const existing = new Set(edges.map((e) => e.id));
  let candidate = `edge-${idCounter++}`;
  while (existing.has(candidate)) {
    candidate = `edge-${idCounter++}`;
  }
  return candidate;
}

function nextUniqueOrbitId(nodes: readonly StudioNode[]): number {
  const used = new Set<number>();
  for (const node of nodes) {
    if (node.kind === 'sound') {
      used.add(node.orbitId);
    }
  }
  let orbit = 1;
  while (used.has(orbit)) {
    orbit++;
  }
  return orbit;
}

/** Gap between the cards of a kit dropped at one point on the canvas. */
export const KIT_CARD_STEP_X = 320;

function findNonOverlappingPosition(
  nodes: readonly StudioNode[],
  baseX: number,
  startY = 80,
  stepY = 160,
): NodePosition {
  let x = baseX;
  let y = startY;
  for (let attempt = 0; attempt < 40; attempt++) {
    const overlaps = nodes.some(
      (n) => Math.abs(n.position.x - x) < 130 && Math.abs(n.position.y - y) < 110,
    );
    if (!overlaps) {
      return { x, y };
    }
    y += stepY;
    if (y > 960) {
      y = startY;
      x += 170;
    }
  }
  return { x, y };
}

function buildSoundNodeFromPreset(
  preset: SoundPresetDef,
  nodes: readonly StudioNode[],
  position?: NodePosition,
): SoundNode {
  const id = nextUniqueNodeId(preset.soundType, nodes);
  const orbitId = nextUniqueOrbitId(nodes);
  const resolvedPosition = position
    ? { x: position.x, y: position.y }
    : findNonOverlappingPosition(nodes, 110, 80, 160);

  return {
    id,
    kind: 'sound',
    soundType: preset.soundType,
    role: preset.role,
    label: preset.name,
    presetId: preset.id,
    orbitId,
    position: resolvedPosition,
    expanded: false,
    muted: false,
    solo: false,
    params: structuredClone(preset.params),
  } as SoundNode;
}

function buildFxNodeFromPreset(
  preset: FxPresetDef,
  nodes: readonly StudioNode[],
  position?: NodePosition,
): FxNode {
  const id = nextUniqueNodeId(`fx-${preset.fxType}`, nodes);
  const resolvedPosition = position
    ? { x: position.x, y: position.y }
    : findNonOverlappingPosition(nodes, 480, 80, 160);

  return {
    id,
    kind: 'fx',
    fxType: preset.fxType,
    label: preset.name,
    presetId: preset.id,
    position: resolvedPosition,
    bypassed: false,
    params: structuredClone(preset.params),
  } as FxNode;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function createInitialDoc(): PatchDocument {
  return STARTER_RIGS[0].build();
}

function bulkRemoveWarning(keptMaster: boolean, keptStage: boolean): string | null {
  if (keptMaster && keptStage) return 'The Master card and one stage stay, so the set can still play.';
  if (keptMaster) return 'The Master card cannot be removed.';
  if (keptStage) return 'At least one stage must stay in your set.';
  return null;
}

function makeToast(kind: StudioToast['kind'], text: string): StudioToast {
  return { id: toastCounter++, kind, text };
}

export const usePatchStore = create<PatchStoreState>()((set, get) => {
  const commitDoc = (nextDoc: PatchDocument, recordHistory = true, extra?: Partial<PatchStoreState>) => {
    set((state) => ({
      doc: nextDoc,
      past: recordHistory ? pushHistory(state.past, state.doc) : state.past,
      future: recordHistory ? [] : state.future,
      ...extra,
    }));
  };

  return {
    doc: createInitialDoc(),
    past: [],
    future: [],
    ...selectOnly(null),
    hoveredNodeId: null,
    toast: null,
    documentLoads: 0,

    loadRig: (rigId) => {
      const rig = STARTER_RIGS.find((r) => r.id === rigId);
      if (!rig) {
        set({ toast: makeToast('warn', `Could not find starter rig "${rigId}".`) });
        return;
      }
      const replaced = get().doc;
      const loaded = rig.build();
      commitDoc(loaded, true, {
        ...selectOnly(null),
        hoveredNodeId: null,
        documentLoads: get().documentLoads + 1,
      });
      markDocumentLoad(replaced, loaded);
    },

    loadDocument: (doc, recordHistory = true) => {
      const validation = validatePatchDocument(doc);
      if (!validation.ok) {
        set({ toast: makeToast('error', `Could not load patch: ${validation.error}`) });
        return;
      }
      const cloned = structuredClone(validation.doc);
      if (recordHistory) {
        const replaced = get().doc;
        commitDoc(cloned, true, {
          ...selectOnly(null),
          hoveredNodeId: null,
          documentLoads: get().documentLoads + 1,
        });
        markDocumentLoad(replaced, cloned);
      } else {
        set({
          doc: cloned,
          past: [],
          future: [],
          ...selectOnly(null),
          hoveredNodeId: null,
          documentLoads: get().documentLoads + 1,
        });
      }
    },

    updateMeta: (partial, recordHistory = true) => {
      const { doc } = get();
      const nextMeta: PatchMeta = {
        ...doc.meta,
        ...partial,
        bpm: partial.bpm !== undefined ? clampBpm(partial.bpm) : doc.meta.bpm,
        swing: partial.swing !== undefined ? clamp(partial.swing, 0, 1) : doc.meta.swing,
      };
      commitDoc({ ...doc, meta: nextMeta }, recordHistory);
    },

    setPlayMode: (mode) => {
      set((state) => ({
        doc: {
          ...state.doc,
          transport: { ...state.doc.transport, playMode: mode },
        },
      }));
    },

    setActiveStage: (stageId) => {
      const { doc } = get();
      const exists = doc.nodes.some((n) => n.kind === 'stage' && n.id === stageId);
      if (!exists) return;
      set((state) => ({
        doc: {
          ...state.doc,
          transport: { ...state.doc.transport, activeStageId: stageId },
        },
      }));
    },

    setQuantize: (partial) => {
      set((state) => ({
        doc: {
          ...state.doc,
          transport: { ...state.doc.transport, ...partial },
        },
      }));
    },

    addSoundFromPreset: (presetId, targetStageId, position) => {
      const preset = getPresetById(presetId);
      if (!preset || preset.kind !== 'sound') {
        set({ toast: makeToast('warn', `Sound preset "${presetId}" was not found.`) });
        return null;
      }

      const { doc } = get();
      const newNode = buildSoundNodeFromPreset(preset, doc.nodes, position);
      let nextEdges = doc.edges;
      const nextNodes = [...doc.nodes, newNode];
      let nextDoc: PatchDocument = { ...doc, nodes: nextNodes, edges: nextEdges };

      if (targetStageId) {
        const check = canConnect(nextDoc, newNode.id, targetStageId);
        if (check.valid) {
          const edge: StudioEdge = {
            id: nextUniqueEdgeId(nextEdges),
            source: newNode.id,
            target: targetStageId,
          };
          nextEdges = [...nextEdges, edge];
          nextDoc = { ...nextDoc, edges: nextEdges };
        }
      }

      commitDoc(nextDoc, true, selectOnly(newNode.id));
      return newNode.id;
    },

    addFxFromPreset: (presetId, targetStageId, position) => {
      const preset = getPresetById(presetId);
      if (!preset || preset.kind !== 'fx') {
        set({ toast: makeToast('warn', `Effect preset "${presetId}" was not found.`) });
        return null;
      }

      const { doc } = get();
      const newNode = buildFxNodeFromPreset(preset, doc.nodes, position);
      let nextEdges = doc.edges;
      const nextNodes = [...doc.nodes, newNode];
      let nextDoc: PatchDocument = { ...doc, nodes: nextNodes, edges: nextEdges };

      if (targetStageId) {
        const check = canConnect(nextDoc, newNode.id, targetStageId);
        if (check.valid) {
          const edge: StudioEdge = {
            id: nextUniqueEdgeId(nextEdges),
            source: newNode.id,
            target: targetStageId,
          };
          nextEdges = [...nextEdges, edge];
          nextDoc = { ...nextDoc, edges: nextEdges };
        }
      }

      commitDoc(nextDoc, true, selectOnly(newNode.id));
      return newNode.id;
    },

    addTransitionKit: (kitId, targetStageId, anchor) => {
      const kit = TRANSITION_KITS.find((k) => k.id === kitId);
      if (!kit) {
        set({ toast: makeToast('warn', `Transition kit "${kitId}" was not found.`) });
        return [];
      }

      const { doc } = get();
      const targetStage = doc.nodes.find((n) => n.kind === 'stage' && n.id === targetStageId);
      if (!targetStage) {
        set({ toast: makeToast('warn', 'Target stage does not exist.') });
        return [];
      }

      const nodes = [...doc.nodes];
      const edges = [...doc.edges];
      const createdIds: string[] = [];

      for (const presetId of kit.presetIds) {
        const preset = getPresetById(presetId);
        if (!preset) continue;
        const at = anchor ? { x: anchor.x + createdIds.length * KIT_CARD_STEP_X, y: anchor.y } : undefined;
        const created =
          preset.kind === 'sound'
            ? buildSoundNodeFromPreset(preset, nodes, at)
            : buildFxNodeFromPreset(preset, nodes, at);
        nodes.push(created);
        createdIds.push(created.id);
      }

      if (createdIds.length === 0) {
        return [];
      }

      let workingDoc: PatchDocument = { ...doc, nodes, edges };

      const tryWire = (source: string, target: string) => {
        const check = canConnect(workingDoc, source, target);
        if (check.valid) {
          const newEdge: StudioEdge = {
            id: nextUniqueEdgeId(workingDoc.edges),
            source,
            target,
          };
          workingDoc = { ...workingDoc, edges: [...workingDoc.edges, newEdge] };
        }
      };

      if (kit.wireStrategy === 'chain-to-stage') {
        for (let i = 0; i < createdIds.length - 1; i++) {
          tryWire(createdIds[i], createdIds[i + 1]);
        }
        tryWire(createdIds[createdIds.length - 1], targetStageId);
      } else {
        for (const id of createdIds) {
          tryWire(id, targetStageId);
        }
      }

      commitDoc(workingDoc, true, selectOnly(createdIds[0] ?? null));
      return createdIds;
    },

    spliceExistingFx: (edgeId, fxId) => {
      const { doc } = get();
      const plan = planExistingFxSplice(doc, edgeId, fxId);
      if (!plan.ok) {
        set({ toast: makeToast('warn', plan.reason) });
        return false;
      }
      commitDoc({ ...doc, edges: plan.doc.edges }, true);
      return true;
    },

    spliceFxOntoEdge: (edgeId, fxPresetId) => {
      const { doc } = get();
      const edge = doc.edges.find((e) => e.id === edgeId);
      if (!edge) return null;

      const preset = getPresetById(fxPresetId);
      if (!preset || preset.kind !== 'fx') {
        set({ toast: makeToast('warn', `Effect preset "${fxPresetId}" was not found.`) });
        return null;
      }

      const sourceNode = doc.nodes.find((n) => n.id === edge.source);
      const targetNode = doc.nodes.find((n) => n.id === edge.target);
      if (!sourceNode || !targetNode) return null;

      const midpoint: NodePosition = {
        x: Math.round((sourceNode.position.x + targetNode.position.x) / 2),
        y: Math.round((sourceNode.position.y + targetNode.position.y) / 2),
      };

      const fxNode = buildFxNodeFromPreset(preset, doc.nodes, midpoint);
      const baseEdges = doc.edges.filter((e) => e.id !== edgeId);
      const docWithNode: PatchDocument = {
        ...doc,
        nodes: [...doc.nodes, fxNode],
        edges: baseEdges,
      };

      const firstCheck = canConnect(docWithNode, edge.source, fxNode.id);
      if (!firstCheck.valid) {
        set({ toast: makeToast('warn', firstCheck.reason ?? 'Cannot insert effect on this cable.') });
        return null;
      }

      const firstEdge: StudioEdge = {
        id: nextUniqueEdgeId(doc.edges),
        source: edge.source,
        target: fxNode.id,
      };
      const docWithFirstEdge: PatchDocument = {
        ...docWithNode,
        edges: [...baseEdges, firstEdge],
      };

      const secondCheck = canConnect(docWithFirstEdge, fxNode.id, edge.target);
      if (!secondCheck.valid) {
        set({ toast: makeToast('warn', secondCheck.reason ?? 'Cannot insert effect on this cable.') });
        return null;
      }

      const secondEdge: StudioEdge = {
        id: nextUniqueEdgeId([...doc.edges, firstEdge]),
        source: fxNode.id,
        target: edge.target,
      };

      commitDoc(
        {
          ...docWithFirstEdge,
          edges: [...docWithFirstEdge.edges, secondEdge],
        },
        true,
        selectOnly(fxNode.id),
      );
      return fxNode.id;
    },

    updateNodeParams: (nodeId, paramPatch, recordHistory = true) => {
      const { doc } = get();
      let changed = false;
      const nextNodes = doc.nodes.map((node) => {
        if (node.id !== nodeId) return node;
        if (node.kind === 'sound') {
          changed = true;
          return {
            ...node,
            params: { ...node.params, ...paramPatch },
          } as SoundNode;
        }
        if (node.kind === 'fx') {
          changed = true;
          return {
            ...node,
            params: { ...node.params, ...paramPatch },
          } as FxNode;
        }
        if (node.kind === 'master' && typeof paramPatch.gain === 'number') {
          changed = true;
          return {
            ...node,
            gain: clamp(paramPatch.gain, 0, 2),
          };
        }
        return node;
      });
      if (!changed) return;
      commitDoc({ ...doc, nodes: nextNodes }, recordHistory);
    },

    updateNodeLabel: (nodeId, label) => {
      const { doc } = get();
      const target = doc.nodes.find((n) => n.id === nodeId);
      if (!target || target.label === label) return;
      const nextNodes = doc.nodes.map((n) => (n.id === nodeId ? { ...n, label } : n));
      commitDoc({ ...doc, nodes: nextNodes }, true);
    },

    applySoundPresetToNode: (nodeId, presetId) => {
      const { doc } = get();
      const target = doc.nodes.find((n) => n.id === nodeId);
      if (!target || target.kind !== 'sound') {
        set({ toast: makeToast('warn', 'Select a sound card to apply a sound preset.') });
        return;
      }

      const preset = getPresetById(presetId);
      if (!preset || preset.kind !== 'sound' || preset.soundType !== target.soundType) {
        set({
          toast: makeToast('warn', 'That preset does not match this sound card type.'),
        });
        return;
      }

      const nextNodes = doc.nodes.map((node) => {
        if (node.id !== nodeId || node.kind !== 'sound') return node;
        return {
          ...node,
          presetId: preset.id,
          label: preset.name,
          params: structuredClone(preset.params),
        } as SoundNode;
      });

      commitDoc({ ...doc, nodes: nextNodes }, true);
    },

    moveNode: (nodeId, position) => {
      set((state) => {
        const exists = state.doc.nodes.some((n) => n.id === nodeId);
        if (!exists) return state;
        return {
          doc: {
            ...state.doc,
            nodes: state.doc.nodes.map((node) =>
              node.id === nodeId ? { ...node, position: { x: position.x, y: position.y } } : node,
            ),
          },
        };
      });
    },

    toggleNodeExpanded: (nodeId) => {
      set((state) => ({
        doc: {
          ...state.doc,
          nodes: state.doc.nodes.map((node) =>
            node.id === nodeId && node.kind === 'sound'
              ? { ...node, expanded: !node.expanded }
              : node,
          ),
        },
      }));
    },

    setSoundLevel: (nodeId, db, recordHistory = true) => {
      const { doc } = get();
      const target = doc.nodes.find((n) => n.id === nodeId && n.kind === 'sound');
      if (!target || target.kind !== 'sound') return;
      const level = clampSoundLevel(db);
      if ((target.level ?? 0) === level) return;
      const nextNodes = doc.nodes.map((node) =>
        node.id === nodeId && node.kind === 'sound' ? { ...node, level } : node,
      );
      commitDoc({ ...doc, nodes: nextNodes }, recordHistory);
    },

    toggleNodeMute: (nodeId) => {
      const { doc } = get();
      const target = doc.nodes.find((n) => n.id === nodeId && n.kind === 'sound');
      if (!target) return;
      const nextNodes = doc.nodes.map((node) =>
        node.id === nodeId && node.kind === 'sound' ? { ...node, muted: !node.muted } : node,
      );
      commitDoc({ ...doc, nodes: nextNodes }, true);
    },

    toggleNodeSolo: (nodeId) => {
      const { doc } = get();
      const target = doc.nodes.find((n) => n.id === nodeId && n.kind === 'sound');
      if (!target) return;
      const nextNodes = doc.nodes.map((node) =>
        node.id === nodeId && node.kind === 'sound' ? { ...node, solo: !node.solo } : node,
      );
      commitDoc({ ...doc, nodes: nextNodes }, true);
    },

    toggleFxBypass: (nodeId) => {
      const { doc } = get();
      const target = doc.nodes.find((n) => n.id === nodeId && n.kind === 'fx');
      if (!target) return;
      const nextNodes = doc.nodes.map((node) =>
        node.id === nodeId && node.kind === 'fx' ? { ...node, bypassed: !node.bypassed } : node,
      );
      commitDoc({ ...doc, nodes: nextNodes }, true);
    },

    inspireNode: (nodeId, rng = Math.random) => {
      const { doc } = get();
      const target = doc.nodes.find((n): n is SoundNode => n.id === nodeId && n.kind === 'sound');
      if (!target) return;
      const mutated = mutateSoundNode(target, rng);
      const nextNodes = doc.nodes.map((node) => (node.id === nodeId ? mutated : node));
      commitDoc({ ...doc, nodes: nextNodes }, true);
    },

    connectEdge: (source, target, options) => {
      const { doc } = get();
      const check = canConnect(doc, source, target);
      if (!check.valid) {
        set({ toast: makeToast('warn', check.reason ?? 'Cannot connect those cards.') });
        return false;
      }

      const newEdge: StudioEdge = {
        id: nextUniqueEdgeId(doc.edges),
        source,
        target,
      };
      const wired: PatchDocument = { ...doc, edges: [...doc.edges, newEdge] };
      commitDoc(options?.keepStages ? routeStagesThroughFx(wired, source, target, nextUniqueEdgeId) : wired, true);
      return true;
    },

    attachFxFromPreset: (afterId, fxPresetId) => {
      const preset = getPresetById(fxPresetId);
      if (!preset || preset.kind !== 'fx') {
        set({ toast: makeToast('warn', `Effect preset "${fxPresetId}" was not found.`) });
        return null;
      }
      const { doc } = get();
      const after = doc.nodes.find((node) => node.id === afterId);
      if (!after || (after.kind !== 'sound' && after.kind !== 'fx')) return null;
      const fxNode = buildFxNodeFromPreset(preset, doc.nodes, { x: after.position.x + KIT_CARD_STEP_X, y: after.position.y });
      const withNode: PatchDocument = { ...doc, nodes: [...doc.nodes, fxNode] };
      const check = canConnect(withNode, afterId, fxNode.id);
      if (!check.valid) {
        set({ toast: makeToast('warn', check.reason ?? 'Cannot add the effect there.') });
        return null;
      }
      const wired: PatchDocument = {
        ...withNode,
        edges: [...withNode.edges, { id: nextUniqueEdgeId(withNode.edges), source: afterId, target: fxNode.id }],
      };
      commitDoc(routeStagesThroughFx(wired, afterId, fxNode.id, nextUniqueEdgeId), true, selectOnly(fxNode.id));
      return fxNode.id;
    },

    removeEdge: (edgeId) => {
      const { doc } = get();
      const edge = doc.edges.find((e) => e.id === edgeId);
      if (!edge) return;
      const unplugged: PatchDocument = { ...doc, edges: doc.edges.filter((e) => e.id !== edgeId) };
      // Unplugging a cable between cards keeps the sound in its parts; a stage cable is a real unwire.
      const intoStage = doc.nodes.some((n) => n.id === edge.target && n.kind === 'stage');
      commitDoc(intoStage ? unplugged : keepStagesAfterRemoval(doc, unplugged, nextUniqueEdgeId), true);
    },

    removeNode: (nodeId) => {
      const { doc } = get();
      const target = doc.nodes.find((n) => n.id === nodeId);
      if (!target) return;

      if (target.kind === 'master') {
        set({ toast: makeToast('warn', 'The Master card cannot be removed.') });
        return;
      }

      if (target.kind === 'stage') {
        const remainingStages = doc.nodes.filter((n) => n.kind === 'stage' && n.id !== nodeId);
        if (remainingStages.length === 0 || doc.stageOrder.length <= 1) {
          set({ toast: makeToast('warn', 'At least one stage must stay in your set.') });
          return;
        }

        const oldIndex = doc.stageOrder.indexOf(nodeId);
        const nextStageOrder = doc.stageOrder.filter((id) => id !== nodeId);
        const fallbackOrder =
          nextStageOrder.length > 0 ? nextStageOrder : remainingStages.map((s) => s.id);

        let nextActiveStageId = doc.transport.activeStageId;
        if (nextActiveStageId === nodeId) {
          const clampedIdx = clamp(oldIndex >= 0 ? oldIndex : 0, 0, fallbackOrder.length - 1);
          nextActiveStageId = fallbackOrder[clampedIdx];
        }

        const nextNodes = doc.nodes.filter((n) => n.id !== nodeId);
        const nextEdges = doc.edges.filter((e) => e.source !== nodeId && e.target !== nodeId);

        commitDoc(
          {
            ...doc,
            transport: { ...doc.transport, activeStageId: nextActiveStageId },
            stageOrder: fallbackOrder,
            nodes: nextNodes,
            edges: nextEdges,
          },
          true,
          dropFromSelection(get(), [nodeId]),
        );
        return;
      }

      const nextNodes = doc.nodes.filter((n) => n.id !== nodeId);
      const nextEdges = doc.edges.filter((e) => e.source !== nodeId && e.target !== nodeId);
      commitDoc(
        keepStagesAfterRemoval(doc, { ...doc, nodes: nextNodes, edges: nextEdges }, nextUniqueEdgeId),
        true,
        dropFromSelection(get(), [nodeId]),
      );
    },

    removeNodes: (nodeIds) => {
      const result = removeNodesFromDoc(get().doc, nodeIds);
      const warning = bulkRemoveWarning(result.keptMaster, result.keptStageId !== null);
      if (result.removedIds.length > 0) {
        const kept = keepStagesAfterRemoval(get().doc, result.doc, nextUniqueEdgeId);
        commitDoc(kept, true, dropFromSelection(get(), result.removedIds));
      }
      if (warning) set({ toast: makeToast('warn', warning) });
    },

    newProject: () => {
      const replaced = get().doc;
      const loaded = buildNewSongDocument(replaced);
      commitDoc(loaded, true, {
        ...selectOnly(null),
        hoveredNodeId: null,
        documentLoads: get().documentLoads + 1,
        toast: makeToast('info', NEW_SONG_LABELS.toast),
      });
      markDocumentLoad(replaced, loaded);
    },

    unplugKickFromStage: (stageId) => {
      const { doc } = get();
      const kickIds = new Set(
        doc.nodes
          .filter((n): n is SoundNode => n.kind === 'sound' && n.soundType === 'kick')
          .map((k) => k.id),
      );
      if (kickIds.size === 0) return;

      const nextEdges = doc.edges.filter(
        (e) => !(e.target === stageId && kickIds.has(e.source)),
      );
      if (nextEdges.length === doc.edges.length) return;

      commitDoc({ ...doc, edges: nextEdges }, true);
    },

    addStage: (name, kind, bars) => {
      const { doc } = get();
      const slug =
        name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '') || 'custom';
      const id = nextUniqueNodeId(`stage-${slug}`, doc.nodes);

      const stages = doc.nodes.filter((n): n is StageNode => n.kind === 'stage');
      const maxStageY = stages.length > 0 ? Math.max(...stages.map((s) => s.position.y)) : -70;
      const newY = maxStageY + 130;

      const newStage: StageNode = {
        id,
        kind: 'stage',
        stageKind: kind,
        label: name.trim() || 'STAGE',
        bars,
        position: { x: 820, y: newY },
      };

      const nextNodes = doc.nodes.map((node) => {
        if (node.kind === 'master' && node.position.y <= newY + 120) {
          return { ...node, position: { x: node.position.x, y: newY + 160 } };
        }
        return node;
      });
      nextNodes.push(newStage);

      commitDoc(
        {
          ...doc,
          stageOrder: [...doc.stageOrder, id],
          nodes: nextNodes,
        },
        true,
      );
      return id;
    },

    reorderStages: (stageOrder) => {
      const { doc } = get();
      if (stageOrder.length === 0) return;
      const stageIdSet = new Set(doc.nodes.filter((n) => n.kind === 'stage').map((n) => n.id));
      const uniqueOrder: string[] = [];
      const seen = new Set<string>();
      for (const id of stageOrder) {
        if (stageIdSet.has(id) && !seen.has(id)) {
          uniqueOrder.push(id);
          seen.add(id);
        }
      }
      if (uniqueOrder.length !== doc.stageOrder.length) return;
      const same = uniqueOrder.every((id, i) => id === doc.stageOrder[i]);
      if (same) return;

      commitDoc({ ...doc, stageOrder: uniqueOrder }, true);
    },

    updateStageBars: (stageId, bars) => {
      const { doc } = get();
      const target = doc.nodes.find((n) => n.id === stageId && n.kind === 'stage');
      if (!target || (target.kind === 'stage' && target.bars === bars)) return;
      const nextNodes = doc.nodes.map((node) =>
        node.id === stageId && node.kind === 'stage' ? { ...node, bars } : node,
      );
      commitDoc({ ...doc, nodes: nextNodes }, true);
    },

    setTrackCell: (rowId, stageId, tapIds) => {
      const { doc } = get();
      const next = setCellTaps(doc, rowId, stageId, tapIds, nextUniqueEdgeId);
      if (next !== doc) commitDoc(next, true);
    },

    setSelectedNode: (nodeId) => set(selectOnly(nodeId)),
    setSelectedNodes: (nodeIds) => set(selectMany(nodeIds)),
    setHoveredNode: (nodeId) => set({ hoveredNodeId: nodeId }),
    showToast: (kind, text) => set({ toast: makeToast(kind, text) }),
    clearToast: () => set({ toast: null }),

    undo: () => set((state) => undoState(state) ?? state),
    redo: () => set((state) => redoState(state) ?? state),
  };
});
