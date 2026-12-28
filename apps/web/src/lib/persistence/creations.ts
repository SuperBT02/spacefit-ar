import { createStore, del, entries, get, set } from 'idb-keyval';
import { countPrimitives, createDocumentId, isSceneDocument, type SceneDocument } from '@spacefit/core/scene';
import type { Dimensions } from '@spacefit/core/units';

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

/* ── Fichier de création : sauvegarde hors du navigateur et transfert entre appareils ──── */

const FILE_FORMAT = 'spacefit-creation';

/** Contenu d'un fichier `.spacefit.json` : le document, tel quel. */
export function exportCreationFile(doc: SceneDocument): Blob {
  return new Blob([JSON.stringify({ format: FILE_FORMAT, version: 1, doc }, null, 2)], { type: 'application/json' });
}

export class InvalidCreationFileError extends Error {
  constructor() {
    super('Ce fichier n’est pas une création SpaceFit valide.');
    this.name = 'InvalidCreationFileError';
  }
}

/**
 * Importe une création depuis un fichier. Le document est validé avant d'être enregistré ;
 * s'il existe déjà une création du même identifiant, la copie importée en reçoit un neuf.
 */
export async function importCreationFile(file: Blob): Promise<StoredCreation> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    throw new InvalidCreationFileError();
  }
  const candidate = typeof parsed === 'object' && parsed !== null && 'doc' in parsed ? (parsed as { doc: unknown }).doc : parsed;
  if (!isSceneDocument(candidate)) throw new InvalidCreationFileError();

  const now = Date.now();
  const exists = (await getCreation(candidate.id)) !== undefined;
  const doc: SceneDocument = {
    ...candidate,
    id: exists ? createDocumentId() : candidate.id,
    name: exists ? `${candidate.name} (importée)` : candidate.name,
    meta: { ...candidate.meta, source: 'studio', updatedAt: now },
  };
  // Le moteur 3D n'est chargé qu'ici, à l'import : la page « Créations » reste légère.
  const [{ computeExactBounds }, { renderDocumentImage }] = await Promise.all([import('@spacefit/core/csg'), import('@/three/thumbnails')]);
  const creation: StoredCreation = {
    doc,
    size: computeExactBounds(doc).size,
    pieceCount: countPrimitives(doc),
    thumbnail: await renderDocumentImage(doc).catch(() => null),
    updatedAt: now,
  };
  await saveCreation(creation);
  return creation;
}

/* ── Stockage persistant ──────────────────────────────────────────────────────────────── */

export type PersistenceStatus = 'persistent' | 'best-effort' | 'unknown';

/** Le navigateur a-t-il promis de ne pas effacer nos données quand la place manque ? */
export async function getPersistenceStatus(): Promise<PersistenceStatus> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persisted) return 'unknown';
  return (await navigator.storage.persisted().catch(() => false)) ? 'persistent' : 'best-effort';
}

/**
 * Demande un stockage persistant (sans effet s'il est déjà accordé). Sans lui, le
 * navigateur peut supprimer les créations d'un site peu visité pour libérer de la place.
 */
export async function requestPersistentStorage(): Promise<PersistenceStatus> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) return 'unknown';
  return (await navigator.storage.persist().catch(() => false)) ? 'persistent' : 'best-effort';
}
