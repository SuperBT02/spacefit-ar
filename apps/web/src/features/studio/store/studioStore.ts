import { create } from 'zustand';
import type { Recipe } from '@spacefit/core/commands';
import type { BlueprintView } from '@spacefit/core/geometry';
import { applyCommand, EMPTY_HISTORY, redo, undo, type ApplyOptions, type History } from '@spacefit/core/history';
import { createDocumentId, type NodeId, type SceneDocument } from '@spacefit/core/scene';
import { cm, type Meters } from '@spacefit/core/units';

export type StudioTool = 'select' | 'translate' | 'rotate' | 'scale';
export type StudioView = '3d' | BlueprintView | 'split';

export interface SnapSettings {
  /** Pas de la grille en mètres ; 0 = libre. */
  grid: Meters;
  /** Pas de rotation en degrés ; 0 = libre. */
  angle: number;
  /** Magnétisme sur les faces des autres pièces. */
  faces: boolean;
}

export interface CutPreview {
  axis: 'x' | 'y' | 'z';
  /** Position du plan dans le repère monde (m). */
  position: Meters;
  keep: 'min' | 'max';
}

interface StudioState {
  doc: SceneDocument;
  history: History;
  selection: NodeId[];
  tool: StudioTool;
  view: StudioView;
  /** Vue 2D affichée à côté de la 3D en mode « Double vue ». */
  splitView: BlueprintView;
  snap: SnapSettings;
  showDimensions: boolean;
  /** Plan de coupe en cours de réglage, affiché dans les vues. */
  cutPreview: CutPreview | null;
  /** Incrémenté à chaque modification du document : déclenche la sauvegarde automatique. */
  revision: number;
  /** Incrémenté pour demander un recadrage des vues sur l'objet. */
  frameRequest: number;

  dispatch: (recipe: Recipe, label: string, options?: ApplyOptions) => void;
  undo: () => void;
  redo: () => void;
  select: (ids: NodeId | readonly NodeId[], additive?: boolean) => void;
  clearSelection: () => void;
  setTool: (tool: StudioTool) => void;
  setView: (view: StudioView) => void;
  setSplitView: (view: BlueprintView) => void;
  setSnap: (snap: Partial<SnapSettings>) => void;
  setShowDimensions: (show: boolean) => void;
  setCutPreview: (preview: CutPreview | null) => void;
  loadDocument: (doc: SceneDocument) => void;
  requestFrame: () => void;
}

export function createEmptyDocument(name = 'Création sans titre'): SceneDocument {
  const now = Date.now();
  return {
    schemaVersion: 1,
    id: createDocumentId(),
    name,
    rootIds: [],
    nodes: {},
    materials: {},
    meta: { source: 'studio', createdAt: now, updatedAt: now },
  };
}

/** Ne garde de la sélection que les nœuds qui existent encore. */
const pruneSelection = (doc: SceneDocument, selection: NodeId[]): NodeId[] => {
  const kept = selection.filter((id) => id in doc.nodes);
  return kept.length === selection.length ? selection : kept;
};

export const useStudioStore = create<StudioState>()((set) => ({
  doc: createEmptyDocument(),
  history: EMPTY_HISTORY,
  selection: [],
  tool: 'translate',
  view: typeof matchMedia === 'function' && matchMedia('(min-width: 1280px)').matches ? 'split' : '3d',
  splitView: 'front',
  snap: { grid: cm(1), angle: 15, faces: true },
  showDimensions: true,
  cutPreview: null,
  revision: 0,
  frameRequest: 0,

  dispatch: (recipe, label, options) =>
    set((state) => {
      const next = applyCommand({ doc: state.doc, history: state.history }, recipe, label, options);
      if (next.doc === state.doc) return state;
      return { ...next, selection: pruneSelection(next.doc, state.selection), revision: state.revision + 1 };
    }),

  undo: () =>
    set((state) => {
      const next = undo({ doc: state.doc, history: state.history });
      if (next.doc === state.doc) return state;
      return { ...next, selection: pruneSelection(next.doc, state.selection), revision: state.revision + 1, cutPreview: null };
    }),

  redo: () =>
    set((state) => {
      const next = redo({ doc: state.doc, history: state.history });
      if (next.doc === state.doc) return state;
      return { ...next, selection: pruneSelection(next.doc, state.selection), revision: state.revision + 1, cutPreview: null };
    }),

  select: (ids, additive = false) =>
    set((state) => {
      const list = (typeof ids === 'string' ? [ids] : [...ids]) as NodeId[];
      if (!additive) return { selection: list, cutPreview: null };
      // Sélection multiple : un nouveau clic sur une pièce déjà choisie la retire.
      const selection = [...state.selection];
      for (const id of list) {
        const index = selection.indexOf(id);
        if (index >= 0) selection.splice(index, 1);
        else selection.push(id);
      }
      return { selection, cutPreview: null };
    }),

  clearSelection: () => set((state) => (state.selection.length === 0 ? state : { selection: [], cutPreview: null })),
  setTool: (tool) => set({ tool }),
  setView: (view) => set({ view }),
  setSplitView: (splitView) => set({ splitView }),
  setSnap: (snap) => set((state) => ({ snap: { ...state.snap, ...snap } })),
  setShowDimensions: (showDimensions) => set({ showDimensions }),
  setCutPreview: (cutPreview) => set({ cutPreview }),

  loadDocument: (doc) =>
    set((state) => ({
      doc,
      history: EMPTY_HISTORY,
      selection: [],
      cutPreview: null,
      revision: 0,
      frameRequest: state.frameRequest + 1,
    })),
  requestFrame: () => set((state) => ({ frameRequest: state.frameRequest + 1 })),
}));
