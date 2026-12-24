import { applyPatches, enablePatches, produceWithPatches, type Patch } from 'immer';
import type { Recipe } from '@spacefit/core/commands';
import type { SceneDocument } from '@spacefit/core/scene';

enablePatches();

/** Une étape annulable : les patches immer aller et retour, pas une copie du document. */
export interface HistoryEntry {
  label: string;
  patches: Patch[];
  inversePatches: Patch[];
  /** Les étapes consécutives de même clé sont fusionnées (curseur, saisie continue). */
  coalesceKey?: string;
  at: number;
}

export interface History {
  past: HistoryEntry[];
  future: HistoryEntry[];
}

export const EMPTY_HISTORY: History = { past: [], future: [] };

/** Nombre maximal d'étapes conservées. */
export const HISTORY_LIMIT = 200;
/** Délai (ms) pendant lequel deux étapes de même clé fusionnent. */
const COALESCE_WINDOW = 900;

export interface ApplyOptions {
  coalesceKey?: string;
  /** Horodatage injectable pour les tests. */
  now?: number;
}

export interface HistoryState {
  doc: SceneDocument;
  history: History;
}

/**
 * Exécute une commande et l'empile dans l'historique. Si la commande ne change rien,
 * l'état est renvoyé tel quel (pas d'étape vide dans Annuler).
 */
export function applyCommand(
  state: HistoryState,
  recipe: Recipe,
  label: string,
  options: ApplyOptions = {},
): HistoryState {
  const [doc, patches, inversePatches] = produceWithPatches(state.doc, (draft) => {
    recipe(draft as SceneDocument);
  });
  // `meta.updatedAt` change à chaque commande : seul, il ne constitue pas une modification.
  const meaningful = patches.some((patch) => patch.path[0] !== 'meta');
  if (!meaningful) return state;

  const now = options.now ?? Date.now();
  const past = [...state.history.past];
  const last = past.at(-1);
  const entry: HistoryEntry = {
    label,
    patches,
    inversePatches,
    at: now,
    ...(options.coalesceKey !== undefined ? { coalesceKey: options.coalesceKey } : {}),
  };

  if (
    last &&
    options.coalesceKey !== undefined &&
    last.coalesceKey === options.coalesceKey &&
    now - last.at < COALESCE_WINDOW
  ) {
    past[past.length - 1] = {
      ...entry,
      patches: [...last.patches, ...patches],
      // Pour annuler l'ensemble : défaire la seconde étape, puis la première.
      inversePatches: [...inversePatches, ...last.inversePatches],
    };
  } else {
    past.push(entry);
    if (past.length > HISTORY_LIMIT) past.shift();
  }

  return { doc, history: { past, future: [] } };
}

export function undo(state: HistoryState): HistoryState {
  const entry = state.history.past.at(-1);
  if (!entry) return state;
  return {
    doc: applyPatches(state.doc, entry.inversePatches),
    history: { past: state.history.past.slice(0, -1), future: [entry, ...state.history.future] },
  };
}

export function redo(state: HistoryState): HistoryState {
  const [entry, ...future] = state.history.future;
  if (!entry) return state;
  return {
    doc: applyPatches(state.doc, entry.patches),
    history: { past: [...state.history.past, entry], future },
  };
}

export const canUndo = (history: History): boolean => history.past.length > 0;
export const canRedo = (history: History): boolean => history.future.length > 0;
