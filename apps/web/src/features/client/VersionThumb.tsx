import type { SceneDocument } from '@spacefit/core/scene';
import { useEffect, useState } from 'react';
import { getThumbnail } from '@/three/thumbnails';

interface VersionThumbProps {
  versionId: string;
  doc: SceneDocument;
  className?: string;
}

/** Vignette d'une version figée, rendue une fois par le contexte WebGL partagé puis mémorisée. */
export function VersionThumb({ versionId, doc, className }: VersionThumbProps) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getThumbnail(`version:${versionId}`, () => doc).then(
      (rendered) => !cancelled && setUrl(rendered),
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [versionId, doc]);

  return url ? <img src={url} alt="" className={className} /> : <span aria-hidden className={className} />;
}
