import { createStore, del, entries, get, set } from 'idb-keyval';
import type { SceneDocument } from '@/core/scene';
import type { Dimensions } from '@/core/units';

/** Une création enregistrée sur l'appareil (IndexedDB). */
export interface StoredCreation {
  doc: SceneDocument;
  /** Dimensions hors-tout réelles au moment de l'enregistrement (m). */
  size: Dimensions;
  /** Nombre de pièces (primitives). */
  pieceCount: number;
  /** Vignette PNG rendue hors écran ; absente si le rendu a échoué. */
  thumbnail: Blob | null;
  updatedAt: number;
}

const store = createStore('spacefit-ar', 'creations');
const LAST_OPENED_KEY = 'spacefit:last-creation';

export async function saveCreation(creation: StoredCreation): Promise<void> {
  await set(creation.doc.id, creation, store);
}

export async function getCreation(id: string): Promise<StoredCreation | undefined> {
  return get<StoredCreation>(id, store);
}

export async function deleteCreation(id: string): Promise<void> {
  await del(id, store);
  if (getLastOpenedCreationId() === id) localStorage.removeItem(LAST_OPENED_KEY);
}

/** Toutes les créations, de la plus récente à la plus ancienne. */
export async function listCreations(): Promise<StoredCreation[]> {
  const all = await entries<string, StoredCreation>(store);
  return all.map(([, creation]) => creation).sort((a, b) => b.updatedAt - a.updatedAt);
}

export function rememberLastOpenedCreation(id: string): void {
  try {
    localStorage.setItem(LAST_OPENED_KEY, id);
  } catch {
    // Stockage indisponible (navigation privée) : la reprise automatique est simplement désactivée.
  }
}

export function getLastOpenedCreationId(): string | null {
  try {
    return localStorage.getItem(LAST_OPENED_KEY);
  } catch {
    return null;
  }
}
