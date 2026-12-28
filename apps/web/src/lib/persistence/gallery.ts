import { createStore, del, entries, set } from 'idb-keyval';
import type { Dimensions } from '@spacefit/core/units';

/** Une photo de la galerie, enregistrée sur l'appareil (IndexedDB). */
export interface StoredPhoto {
  id: string;
  /** Image brute, SANS filigrane : il est ajouté à l'export, pas gravé dans l'original. */
  blob: Blob;
  width: number;
  height: number;
  /** Nom de l'objet photographié et ses dimensions réelles (m). */
  subjectName: string;
  subjectSize: Dimensions;
  /** Point de vue : « Face », « 3/4 gauche », « Planche 4 angles »… */
  label: string;
  createdAt: number;
}

const store = createStore('spacefit-ar-gallery', 'photos');

export async function savePhoto(photo: Omit<StoredPhoto, 'id' | 'createdAt'>): Promise<StoredPhoto> {
  const stored: StoredPhoto = { ...photo, id: `p_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`, createdAt: Date.now() };
  await set(stored.id, stored, store);
  return stored;
}

/** Toutes les photos, de la plus récente à la plus ancienne. */
export async function listPhotos(): Promise<StoredPhoto[]> {
  const all = await entries<string, StoredPhoto>(store);
  return all.map(([, photo]) => photo).sort((a, b) => b.createdAt - a.createdAt);
}

export async function deletePhoto(id: string): Promise<void> {
  await del(id, store);
}
