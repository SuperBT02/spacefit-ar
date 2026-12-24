import { countPrimitives, createDocumentId, isSceneDocument, type SceneDocument } from '@spacefit/core/scene';
import { deleteCreation, getCreation, listCreations, saveCreation, type StoredCreation } from '@/lib/persistence/creations';
import { runSync, type RemoteCopy, type SyncPorts, type SyncReport } from '@/lib/sync/run';
import { addConflictCopies, listDeviceOnly, listForeignIds, listMetas, removeMeta, setMeta } from '@/lib/sync/syncStorage';
import { ApiRequestError, getRemoteCreation, listRemoteCreations, putRemoteCreation } from './api';

/** Reconstruit la fiche locale d'un document reçu du serveur (cotes, pièces, vignette). */
async function toStored(doc: SceneDocument): Promise<StoredCreation> {
  // Le moteur 3D n'est chargé qu'au moment d'une réception.
  const [{ computeExactBounds }, { renderDocumentImage }] = await Promise.all([import('@spacefit/core/csg'), import('@/three/thumbnails')]);
  return {
    doc,
    size: computeExactBounds(doc).size,
    pieceCount: countPrimitives(doc),
    thumbnail: await renderDocumentImage(doc).catch(() => null),
    updatedAt: Date.now(),
  };
}

function toCopy(creation: { revision: number; deletedAt: string | null; document: Record<string, unknown> }): RemoteCopy<SceneDocument> {
  // Un document que le cœur ne reconnaît pas n'entre jamais dans le stockage local.
  if (!isSceneDocument(creation.document)) throw new ApiRequestError('invalid_document');
  return { revision: creation.revision, deleted: creation.deletedAt !== null, document: creation.document };
}

/**
 * Synchronise les créations de cet appareil avec un atelier. Sont exclues : celles que
 * l'utilisateur garde sur l'appareil, et celles déjà rattachées à un autre atelier.
 */
export async function syncCreations(orgId: string): Promise<SyncReport> {
  const [deviceOnly, foreign] = await Promise.all([listDeviceOnly(orgId), listForeignIds(orgId)]);
  const excluded = new Set([...deviceOnly, ...foreign]);

  const ports: SyncPorts<SceneDocument> = {
    local: {
      list: async () => (await listCreations()).filter((creation) => !excluded.has(creation.doc.id)).map((creation) => ({ id: creation.doc.id, updatedAt: creation.updatedAt })),
      read: async (id) => {
        const creation = await getCreation(id);
        return creation && { document: creation.doc, updatedAt: creation.updatedAt };
      },
      write: async (document) => {
        const stored = await toStored(document);
        await saveCreation(stored);
        return stored.updatedAt;
      },
      remove: deleteCreation,
    },
    meta: {
      all: () => listMetas(orgId),
      set: (meta) => setMeta(orgId, meta),
      remove: (id) => removeMeta(orgId, id),
    },
    remote: {
      list: async () => (await listRemoteCreations(orgId)).filter((remote) => !excluded.has(remote.id)).map((remote) => ({ id: remote.id, revision: remote.revision, deleted: remote.deletedAt !== null })),
      read: async (id) => {
        const creation = await getRemoteCreation(orgId, id);
        return creation && toCopy(creation);
      },
      push: async (document, baseRevision, deleted) => {
        const result = await putRemoteCreation(orgId, document.id, { baseRevision, document: { ...document }, deleted });
        if (result.ok) return { ok: true, revision: result.creation.revision };
        return { ok: false, current: result.current && toCopy(result.current) };
      },
    },
    duplicate: (document, name) => ({ ...document, id: createDocumentId(), name, meta: { ...document.meta, updatedAt: Date.now() } }),
    conflictName: (name) => `${name} (copie en conflit)`,
  };

  const report = await runSync(ports);
  await addConflictCopies(orgId, report.conflicts.map((conflict) => conflict.copyId));
  return report;
}
