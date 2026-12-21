import { lazy } from 'react';
import { HashRouter, Route, Routes } from 'react-router';
import { CatalogPage } from '@/features/catalog/CatalogPage';
import { ErrorBoundary } from './ErrorBoundary';
import { AppShell } from './layout/AppShell';
import { ArPage, GalleryPage, NotFoundPage } from './pages/upcoming';

// La fiche produit embarque React Three Fiber : chargée à la demande.
const ProductPage = lazy(() =>
  import('@/features/catalog/ProductPage').then((module) => ({ default: module.ProductPage })),
);

// Le Studio embarque le moteur 3D et le CSG : chargé à la demande.
const StudioPage = lazy(() => import('@/features/studio/StudioPage').then((module) => ({ default: module.StudioPage })));
const CreationsPage = lazy(() =>
  import('@/features/studio/CreationsPage').then((module) => ({ default: module.CreationsPage })),
);

/**
 * Routage par hash (`/#/produit/…`) : l'application reste déployable sur n'importe quel
 * hébergement statique (GitHub Pages, Netlify…) sans règle de réécriture côté serveur.
 */
export function App() {
  return (
    <ErrorBoundary>
      <HashRouter>
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={<CatalogPage />} />
            <Route path="produit/:productId" element={<ProductPage />} />
            <Route path="studio" element={<StudioPage />} />
            <Route path="ar" element={<ArPage />} />
            <Route path="creations" element={<CreationsPage />} />
            <Route path="galerie" element={<GalleryPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </HashRouter>
    </ErrorBoundary>
  );
}
