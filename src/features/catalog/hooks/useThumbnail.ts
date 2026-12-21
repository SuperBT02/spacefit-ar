import { useEffect, useState } from 'react';
import type { Finish, Product } from '../data/types';

/** URL de la vignette 3D d'un produit dans une finition (`null` tant qu'elle se génère). */
export function useThumbnail(product: Product, finish: Finish): string | null {
  const key = `${product.id}|${finish.id}`;
  const [loaded, setLoaded] = useState<{ key: string; url: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    // Three.js est chargé à la demande : le catalogue s'affiche avant le moteur 3D.
    import('@/three/thumbnails')
      .then(({ getThumbnail }) => getThumbnail(key, () => product.build(finish.materials)))
      .then(
        (url) => {
          if (!cancelled) setLoaded({ key, url });
        },
        (error: unknown) => console.error('Vignette indisponible :', error),
      );
    return () => {
      cancelled = true;
    };
  }, [key, product, finish]);

  return loaded?.key === key ? loaded.url : null;
}
