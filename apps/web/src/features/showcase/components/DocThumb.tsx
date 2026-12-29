import type { SceneDocument } from '@spacefit/core/scene';
import { useEffect, useState } from 'react';
import { getThumbnail } from '@/three/thumbnails';

interface DocThumbProps {
  /** Clé de mémorisation : identifiant du meuble publié et date de publication. */
  cacheKey: string;
  doc: SceneDocument;
  alt: string;
  className?: string;
}

/** Vignette d'un meuble publié, rendue une fois par le contexte WebGL partagé puis mémorisée. */
export function DocThumb({ cacheKey, doc, alt, className }: DocThumbProps) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getThumbnail(`showcase:${cacheKey}`, () => doc).then(
      (rendered) => !cancelled && setUrl(rendered),
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [cacheKey, doc]);

  return url ? <img src={url} alt={alt} className={className} /> : <span role="img" aria-label={alt} className={className} />;
}
