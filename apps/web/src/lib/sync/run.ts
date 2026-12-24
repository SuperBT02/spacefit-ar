import { assertNever } from '@spacefit/core/assertNever';
import { planSync, type LocalCreation, type RemoteCreation, type SyncAction, type SyncMeta } from './plan';

/**
 * Exécution d'une synchronisation. Tout ce qui touche au réseau ou au stockage passe par des
 * ports : la logique se teste sans navigateur ni serveur (voir `run.test.ts`).
 */

/** Une création telle qu'elle voyage : son document, opaque pour ce module. */
export interface SyncDocument {
  id: string;
  name: string;
}

export interface RemoteCopy<D extends SyncDocument> {
  revision: number;
  deleted: boolean;
  document: D;
}

export type PushResult<D extends SyncDocument> = { ok: true; revision: number } | { ok: false; current: RemoteCopy<D> | null };

export interface SyncPorts<D extends SyncDocument> {
  local: {
    list(): Promise<LocalCreation[]>;
    read(id: string): Promise<{ document: D; updatedAt: number } | undefined>;
    /** Enregistre un document venu du serveur ; rend sa date locale d'enregistrement. */
    write(document: D): Promise<number>;
    remove(id: string): Promise<void>;
  };
  meta: {
    all(): Promise<SyncMeta[]>;
    set(meta: SyncMeta): Promise<void>;
    remove(id: string): Promise<void>;
  };
  remote: {
    list(): Promise<RemoteCreation[]>;
    read(id: string): Promise<RemoteCopy<D> | null>;
    push(document: D, baseRevision: number, deleted: boolean): Promise<PushResult<D>>;
  };
  /** Copie d'un document sous un nouvel identifiant (conflit : on garde les deux versions). */
  duplicate(document: D, name: string): D;
  conflictName(name: string): string;
}

export interface SyncReport {
  pushed: string[];
  pulled: string[];
  removed: string[];
  /** Créations dont une copie « en conflit » a été créée, avec l'identifiant de la copie. */
  conflicts: Array<{ id: string; copyId: string }>;
  /** Créations qui n'ont pas pu être traitées cette fois (réseau, erreur) : elles restent en attente. */
  failed: string[];
}

export async function runSync<D extends SyncDocument>(ports: SyncPorts<D>): Promise<SyncReport> {
  const report: SyncReport = { pushed: [], pulled: [], removed: [], conflicts: [], failed: [] };
  const [locals, metas, remotes] = await Promise.all([ports.local.list(), ports.meta.all(), ports.remote.list()]);

  for (const action of planSync(locals, metas, remotes)) {
    try {
      await apply(ports, action, report);
    } catch {
      // Une création en échec ne bloque pas les autres ; elle sera reprise au prochain passage.
      report.failed.push(action.id);
    }
  }
  return report;
}

async function apply<D extends SyncDocument>(ports: SyncPorts<D>, action: SyncAction, report: SyncReport): Promise<void> {
  const { id } = action;
  switch (action.type) {
    case 'push': {
      const local = await ports.local.read(id);
      if (!local) return;
      const result = await ports.remote.push(local.document, action.baseRevision, false);
      if (result.ok) {
        await ports.meta.set({ id, baseRevision: result.revision, syncedUpdatedAt: local.updatedAt });
        report.pushed.push(id);
        return;
      }
      // Le serveur a bougé entre le plan et l'envoi : même traitement qu'un conflit.
      return resolveConflict(ports, id, result.current, report);
    }
    case 'push-delete': {
      const current = await ports.remote.read(id);
      if (!current) return ports.meta.remove(id);
      const result = await ports.remote.push(current.document, action.baseRevision, true);
      if (result.ok) {
        await ports.meta.remove(id);
        report.removed.push(id);
      } else if (result.current && !result.current.deleted) {
        // Modifiée ailleurs entre-temps : la modification l'emporte sur la suppression.
        await pull(ports, id, result.current, report);
      } else {
        await ports.meta.remove(id);
      }
      return;
    }
    case 'pull':
      return pull(ports, id, await ports.remote.read(id), report);
    case 'remove-local':
      await ports.local.remove(id);
      await ports.meta.remove(id);
      report.removed.push(id);
      return;
    case 'conflict':
      return resolveConflict(ports, id, await ports.remote.read(id), report);
    case 'forget':
      return ports.meta.remove(id);
    default:
      return assertNever(action);
  }
}

async function pull<D extends SyncDocument>(ports: SyncPorts<D>, id: string, remote: RemoteCopy<D> | null, report: SyncReport): Promise<void> {
  if (!remote) return;
  if (remote.deleted) {
    await ports.local.remove(id);
    await ports.meta.remove(id);
    report.removed.push(id);
    return;
  }
  const updatedAt = await ports.local.write(remote.document);
  await ports.meta.set({ id, baseRevision: remote.revision, syncedUpdatedAt: updatedAt });
  report.pulled.push(id);
}

/** Double modification : la version locale devient une nouvelle création, celle du serveur est reprise. */
async function resolveConflict<D extends SyncDocument>(ports: SyncPorts<D>, id: string, remote: RemoteCopy<D> | null, report: SyncReport): Promise<void> {
  const local = await ports.local.read(id);
  if (!local || !remote) return;
  const copy = ports.duplicate(local.document, ports.conflictName(local.document.name));
  // La copie est écrite AVANT d'écraser l'original : une coupure au milieu ne perd rien.
  await ports.local.write(copy);
  await pull(ports, id, remote, report);
  report.conflicts.push({ id, copyId: copy.id });
}
