import { useEffect, useState } from 'react';
import type { Finish, Product } from '../data/types';

/**
 * Vignettes pré-rendues de la première finition de chaque produit (générées par
 * `tools/render-harness`, voir `renderCatalogThumbnails`). Grâce à elles, la page
 * d'accueil s'affiche sans télécharger le moteur 3D.
 */
const STATIC_THUMBNAILS = import.meta.glob<string>('../thumbnails/*.webp', { eager: true, query: '?url', import: 'default' });

function staticThumbnail(product: Product, finish: Finish): string | null {
  if (finish.id !== product.finishes[0].id) return null;
  return STATIC_THUMBNAILS[`../thumbnails/${product.id}.webp`] ?? null;
}

/**
 * URL de la vignette d'un produit dans une finition. La première finition a une image
 * statique, disponible immédiatement ; les autres sont rendues à la demande par le moteur
 * 3D (`null` tant que le rendu n'est pas prêt).
 */
export function useThumbnail(product: Product, finish: Finish): string | null {
  const key = `${product.id}|${finish.id}`;
  const prebuilt = staticThumbnail(product, finish);
  const [rendered, setRendered] = useState<{ key: string; url: string } | null>(null);

  useEffect(() => {
    if (prebuilt) return;
    let cancelled = false;
    import('@/three/thumbnails')
      .then(({ getThumbnail }) => getThumbnail(key, () => product.build(finish.materials)))
      .then(
        (url) => {
          if (!cancelled) setRendered({ key, url });
        },
        (error: unknown) => console.error('Vignette indisponible :', error),
      );
    return () => {
      cancelled = true;
    };
  }, [key, product, finish, prebuilt]);

  return prebuilt ?? (rendered?.key === key ? rendered.url : null);
}
