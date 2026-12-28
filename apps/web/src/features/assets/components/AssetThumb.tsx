import type { Asset } from '@spacefit/contracts';
import { useEffect, useState } from 'react';
import { getAssetNodes } from '@spacefit/core/scene';
import { listCreations } from '@/lib/persistence/creations';
import { cn } from '@/lib/cn';

interface AssetThumbProps {
  asset: Asset;
  className?: string;
}

/**
 * Vignette d'un fichier dans la liste. Un fichier prêt montre le rendu de sa création (gardé sur
 * l'appareil) ; les autres, leur format : aucune image n'est inventée pour un fichier non converti.
 */
export function AssetThumb({ asset, className }: AssetThumbProps) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (asset.status !== 'ready') return;
    let cancelled = false;
    let created: string | null = null;
    void listCreations()
      .then((creations) => creations.find((creation) => getAssetNodes(creation.doc).some((node) => node.assetId === asset.id))?.thumbnail ?? null)
      .then((blob) => {
        if (cancelled || !blob) return;
        created = URL.createObjectURL(blob);
        setUrl(created);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL(created);
      setUrl(null);
    };
  }, [asset.id, asset.status]);

  return (
    <span aria-hidden className={cn('grid shrink-0 place-items-center overflow-hidden rounded-[1.125rem] bg-black/[0.07] text-[0.8125rem] font-extrabold tracking-tight uppercase', className)}>
      {url ? <img src={url} alt="" className="size-full bg-white/60 object-contain" /> : asset.format}
    </span>
  );
}
