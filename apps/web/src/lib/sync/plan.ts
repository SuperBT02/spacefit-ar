import { assertNever } from '@spacefit/core/assertNever';

/**
 * Synchronisation des créations : décision pure, sans réseau ni stockage.
 *
 * Chaque appareil garde, par création déjà échangée avec le serveur, la révision serveur
 * sur laquelle il travaille (`baseRevision`) et la date locale de sa dernière copie
 * synchronisée. `planSync` compare cet état à l'index du serveur et rend la liste des
 * actions à mener. Règles :
 *   - le serveur n'accepte une écriture que si elle part de sa révision courante ;
 *   - une modification l'emporte toujours sur une suppression ;
 *   - en cas de double modification, RIEN n'est perdu : la copie locale devient une
 *     nouvelle création « (copie en conflit) » et la version du serveur est reprise.
 */

/** Ce que l'appareil sait d'une création locale. */
export interface LocalCreation {
  id: string;
  /** Date locale de dernière modification (ms). */
  updatedAt: number;
}

/** Mémoire de synchronisation d'une création, conservée sur l'appareil. */
export interface SyncMeta {
  id: string;
  /** Révision serveur de la dernière copie échangée. */
  baseRevision: number;
  /** `updatedAt` local au moment de cet échange : au-delà, la création est « modifiée ». */
  syncedUpdatedAt: number;
}

/** Ce que le serveur annonce pour une création. */
export interface RemoteCreation {
  id: string;
  revision: number;
  deleted: boolean;
}

export type SyncAction =
  /** Envoyer la copie locale. `baseRevision` 0 = création inconnue du serveur. */
  | { type: 'push'; id: string; baseRevision: number }
  /** Signaler au serveur que la création a été supprimée ici. */
  | { type: 'push-delete'; id: string; baseRevision: number }
  /** Reprendre la version du serveur (nouvelle création ou mise à jour). */
  | { type: 'pull'; id: string }
  /** Supprimer la copie locale : la création a été supprimée ailleurs. */
  | { type: 'remove-local'; id: string }
  /** Les deux côtés ont changé : dupliquer la copie locale, puis reprendre le serveur. */
  | { type: 'conflict'; id: string }
  /** Oublier la mémoire de synchronisation d'une création disparue des deux côtés. */
  | { type: 'forget'; id: string };

export function planSync(locals: readonly LocalCreation[], metas: readonly SyncMeta[], remotes: readonly RemoteCreation[]): SyncAction[] {
  const localById = new Map(locals.map((local) => [local.id, local]));
  const metaById = new Map(metas.map((meta) => [meta.id, meta]));
  const remoteById = new Map(remotes.map((remote) => [remote.id, remote]));
  const ids = [...new Set([...localById.keys(), ...metaById.keys(), ...remoteById.keys()])].sort();

  const actions: SyncAction[] = [];
  for (const id of ids) {
    const action = decide(id, localById.get(id), metaById.get(id), remoteById.get(id));
    if (action) actions.push(action);
  }
  return actions;
}

function decide(id: string, local: LocalCreation | undefined, meta: SyncMeta | undefined, remote: RemoteCreation | undefined): SyncAction | null {
  // Jamais échangée avec le serveur.
  if (!meta) {
    if (local && !remote) return { type: 'push', id, baseRevision: 0 };
    if (!local && remote) return remote.deleted ? null : { type: 'pull', id };
    if (local && remote) {
      // Même identifiant des deux côtés sans histoire commune (fichier importé sur deux
      // appareils) : on ne peut pas savoir laquelle est la bonne, on garde les deux.
      return remote.deleted ? { type: 'push', id, baseRevision: remote.revision } : { type: 'conflict', id };
    }
    return null;
  }

  // Le serveur ne connaît plus cette création (autre base, remise à zéro) : la renvoyer.
  if (!remote) return local ? { type: 'push', id, baseRevision: 0 } : { type: 'forget', id };

  const remoteChanged = remote.revision !== meta.baseRevision;

  // Supprimée sur cet appareil depuis le dernier échange.
  if (!local) {
    if (remote.deleted) return { type: 'forget', id };
    return remoteChanged ? { type: 'pull', id } : { type: 'push-delete', id, baseRevision: meta.baseRevision };
  }

  const localChanged = local.updatedAt > meta.syncedUpdatedAt;
  const state = `${localChanged ? 'local' : 'clean'}:${remoteChanged ? 'remote' : 'same'}` as const;
  switch (state) {
    case 'clean:same':
      // Une suppression déjà connue mais dont la copie locale traîne encore.
      return remote.deleted ? { type: 'remove-local', id } : null;
    case 'clean:remote':
      return remote.deleted ? { type: 'remove-local', id } : { type: 'pull', id };
    case 'local:same':
      return { type: 'push', id, baseRevision: meta.baseRevision };
    case 'local:remote':
      // Supprimée ailleurs mais modifiée ici : la modification l'emporte.
      return remote.deleted ? { type: 'push', id, baseRevision: remote.revision } : { type: 'conflict', id };
    default:
      return assertNever(state);
  }
}
