import { createStore, del, entries, get, set } from 'idb-keyval';
import type { SyncMeta } from './plan';

/**
 * Mémoire de synchronisation de l'appareil (IndexedDB, base séparée des créations).
 * Tout est rangé PAR ATELIER : ce qu'un atelier sait d'une création ne sert jamais à un autre.
 */
const store = createStore('spacefit-sync', 'state');

const metaKey = (orgId: string, id: string) => `meta/${orgId}/${id}`;
const flagKey = (orgId: string, name: 'device-only' | 'conflicts' | 'reprise') => `${name}/${orgId}`;

export async function listMetas(orgId: string): Promise<SyncMeta[]> {
  const prefix = `meta/${orgId}/`;
  return (await entries<string, SyncMeta>(store)).filter(([key]) => key.startsWith(prefix)).map(([, meta]) => meta);
}

/** Identifiants des créations déjà rattachées à un AUTRE atelier sur cet appareil. */
export async function listForeignIds(orgId: string): Promise<Set<string>> {
  const prefix = `meta/${orgId}/`;
  const all = await entries<string, SyncMeta>(store);
  return new Set(all.filter(([key]) => key.startsWith('meta/') && !key.startsWith(prefix)).map(([, meta]) => meta.id));
}

export const setMeta = (orgId: string, meta: SyncMeta): Promise<void> => set(metaKey(orgId, meta.id), meta, store);
export const removeMeta = (orgId: string, id: string): Promise<void> => del(metaKey(orgId, id), store);

async function readIds(orgId: string, name: 'device-only' | 'conflicts'): Promise<string[]> {
  return (await get<string[]>(flagKey(orgId, name), store)) ?? [];
}

/** Créations que l'utilisateur a choisi de garder sur cet appareil seulement. */
export const listDeviceOnly = (orgId: string): Promise<string[]> => readIds(orgId, 'device-only');
export const setDeviceOnly = (orgId: string, ids: readonly string[]): Promise<void> => set(flagKey(orgId, 'device-only'), [...new Set(ids)], store);

/** Copies créées par un conflit, à faire vérifier par l'utilisateur. */
export const listConflictCopies = (orgId: string): Promise<string[]> => readIds(orgId, 'conflicts');
export async function addConflictCopies(orgId: string, ids: readonly string[]): Promise<void> {
  if (ids.length > 0) await set(flagKey(orgId, 'conflicts'), [...new Set([...(await readIds(orgId, 'conflicts')), ...ids])], store);
}

/** L'utilisateur a-t-il déjà dit quoi faire des créations présentes avant sa connexion ? */
export const isRepriseDone = async (orgId: string): Promise<boolean> => (await get<boolean>(flagKey(orgId, 'reprise'), store)) === true;
export const markRepriseDone = (orgId: string): Promise<void> => set(flagKey(orgId, 'reprise'), true, store);
