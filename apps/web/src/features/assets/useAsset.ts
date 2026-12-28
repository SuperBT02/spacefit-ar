import type { Asset } from '@spacefit/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { errorCode, type ProjectErrorCode } from '@/features/projects/useProject';
import { getAsset } from './api';

/** Un job tourne : l'état est relu toutes les deux secondes jusqu'à sa fin. */
export const isWorking = (asset: Asset): boolean => asset.status === 'analysing' || asset.status === 'converting';
const POLL_MS = 2000;

interface AssetState {
  asset: Asset | null;
  loadError: ProjectErrorCode | null;
  /** Remplace le fichier par l'état rendu par l'API après une action. */
  setAsset: (asset: Asset) => void;
}

/** Charge un fichier importé de l'atelier actif et suit son analyse ou sa conversion. */
export function useAsset(orgId: string | undefined, assetId: string | undefined): AssetState {
  const [asset, setAsset] = useState<Asset | null>(null);
  const [loadError, setLoadError] = useState<ProjectErrorCode | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async (): Promise<Asset | null> => {
    if (!orgId || !assetId) return null;
    try {
      const loaded = await getAsset(orgId, assetId);
      setAsset(loaded);
      setLoadError(null);
      return loaded;
    } catch (cause) {
      setLoadError(errorCode(cause));
      return null;
    }
  }, [orgId, assetId]);

  useEffect(() => {
    setAsset(null);
    void load();
  }, [load]);

  const working = asset !== null && isWorking(asset);
  useEffect(() => {
    if (!working) return;
    let stopped = false;
    // `setTimeout` plutôt qu'un intervalle : une requête lente ne s'empile pas sur la suivante.
    const tick = (): void => {
      timer.current = setTimeout(() => {
        void load().then(() => !stopped && tick());
      }, POLL_MS);
    };
    tick();
    return () => {
      stopped = true;
      if (timer.current) clearTimeout(timer.current);
    };
  }, [working, load]);

  return { asset, loadError, setAsset };
}
