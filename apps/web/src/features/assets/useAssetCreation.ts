import type { Asset } from '@spacefit/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { setAssetPartMaterial } from '@spacefit/core/commands';
import { computeExactBounds } from '@spacefit/core/csg';
import { applyCommand, EMPTY_HISTORY } from '@spacefit/core/history';
import { createAssetDocument, getAssetNodes, type MaterialSpec, type SceneDocument } from '@spacefit/core/scene';
import { useSyncStore } from '@/features/account/syncStore';
import { listCreations, saveCreation } from '@/lib/persistence/creations';
import { ensureAssetModels } from '@/three/assets/useAssetModels';
import { renderDocumentImage } from '@/three/thumbnails';

/** Nom de la création : celui du fichier, sans son extension. */
const creationName = (fileName: string): string => fileName.replace(/\.[A-Za-z0-9]+$/, '').replace(/[-_]+/g, ' ').trim() || fileName;

async function persist(doc: SceneDocument, pieceCount: number): Promise<void> {
  await ensureAssetModels(doc);
  const thumbnail = await renderDocumentImage(doc).catch(() => null);
  await saveCreation({ doc, size: computeExactBounds(doc).size, pieceCount, thumbnail, updatedAt: Date.now() });
}

interface AssetCreation {
  /** Création de l'atelier qui porte ce fichier ; `null` tant qu'elle se charge. */
  doc: SceneDocument | null;
  /** Choisit (ou retire, avec `null`) la matière de pièces du modèle. */
  setPartMaterial: (partIds: readonly string[], material: MaterialSpec | null) => void;
  /** Attend que la dernière modification soit enregistrée et envoyée à l'atelier. */
  flush: () => Promise<void>;
}

/**
 * Un fichier prêt devient une création de l'atelier : un document v2 fait d'un seul nœud `asset`.
 * C'est elle qui porte les matières choisies, qui sert de variante dans un projet et qui s'essaie
 * en réalité augmentée. Elle est créée à la première ouverture du rapport, puis retrouvée.
 */
export function useAssetCreation(orgId: string, asset: Asset): AssetCreation {
  const runSync = useSyncStore((state) => state.run);
  const [doc, setDoc] = useState<SceneDocument | null>(null);
  const pending = useRef<Promise<void>>(Promise.resolve());
  const pieceCount = asset.report?.partCount ?? 0;
  const model = asset.derivatives.find((derivative) => derivative.kind === 'web');
  const sha256 = model?.sha256;
  const { dimensions } = asset;

  const save = useCallback(
    (next: SceneDocument): void => {
      // Les enregistrements se suivent : le dernier état l'emporte, sans écriture croisée.
      pending.current = pending.current
        .then(() => persist(next, pieceCount))
        .then(() => runSync(orgId))
        .catch(() => undefined);
    },
    [orgId, pieceCount, runSync],
  );

  useEffect(() => {
    if (!sha256 || !dimensions) return;
    let cancelled = false;
    void listCreations()
      .catch(() => [])
      .then((creations) => {
        if (cancelled) return;
        const existing = creations.find((creation) => getAssetNodes(creation.doc).some((node) => node.assetId === asset.id && node.sha256 === sha256));
        if (existing) return setDoc(existing.doc);
        const created = createAssetDocument({ assetId: asset.id, sha256, name: creationName(asset.name), size: dimensions });
        setDoc(created);
        save(created);
      });
    return () => {
      cancelled = true;
    };
    // `dimensions` est relu à chaque rendu mais ne change pas pour un fichier prêt.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asset.id, sha256, save]);

  const setPartMaterial = useCallback(
    (partIds: readonly string[], material: MaterialSpec | null): void => {
      setDoc((current) => {
        const node = current ? getAssetNodes(current)[0] : undefined;
        if (!current || !node) return current;
        const next = applyCommand({ doc: current, history: EMPTY_HISTORY }, setAssetPartMaterial(node.id, partIds, material), 'Matière de pièce').doc;
        if (next !== current) save(next);
        return next;
      });
    },
    [save],
  );

  return { doc, setPartMaterial, flush: () => pending.current };
}
