import { lazy, Suspense, type ReactElement } from 'react';
import { HashRouter, Route, Routes } from 'react-router';
import { CatalogPage } from '@/features/catalog/CatalogPage';
import { ErrorBoundary } from './ErrorBoundary';
import { AppShell } from './layout/AppShell';
import { NotFoundPage } from './pages/NotFoundPage';

// La fiche produit embarque React Three Fiber : chargée à la demande.
const ProductPage = lazy(() =>
  import('@/features/catalog/ProductPage').then((module) => ({ default: module.ProductPage })),
);

// Le Studio embarque le moteur 3D et le CSG : chargé à la demande.
const StudioPage = lazy(() => import('@/features/studio/StudioPage').then((module) => ({ default: module.StudioPage })));
const CreationsPage = lazy(() =>
  import('@/features/studio/CreationsPage').then((module) => ({ default: module.CreationsPage })),
);

const GalleryPage = lazy(() =>
  import('@/features/gallery/GalleryPage').then((module) => ({ default: module.GalleryPage })),
);

const ConfiguratorPage = lazy(() =>
  import('@/features/configurator/ConfiguratorPage').then((module) => ({ default: module.ConfiguratorPage })),
);
const CutListPage = lazy(() => import('@/features/cutlist/CutListPage').then((module) => ({ default: module.CutListPage })));

// L'essai en situation (caméra, WebXR) s'affiche en plein écran, hors de la coquille.
const ArPage = lazy(() => import('@/features/ar/ArPage').then((module) => ({ default: module.ArPage })));

/**
 * Comptes et ateliers : uniquement dans la cible saas. La condition est écrite ici, sur la
 * variable de build elle-même, pour que la démo n'embarque aucun de ces écrans ni leurs dépendances.
 */
function accountRoutes(): ReactElement {
  const AccountGate = lazy(() => import('@/features/account/AccountGate').then((module) => ({ default: module.AccountGate })));
  const SignInPage = lazy(() => import('@/features/account/SignInPage').then((module) => ({ default: module.SignInPage })));
  const ImportLocalPage = lazy(() => import('@/features/account/ImportLocalPage').then((module) => ({ default: module.ImportLocalPage })));
  const WorkshopCreationsPage = lazy(() =>
    import('@/features/account/WorkshopCreationsPage').then((module) => ({ default: module.WorkshopCreationsPage })),
  );
  const WorkshopPage = lazy(() => import('@/features/account/WorkshopPage').then((module) => ({ default: module.WorkshopPage })));
  // Projets clients (phase 2) : côté atelier, puis la page que le client ouvre depuis son lien.
  const ProjectsPage = lazy(() => import('@/features/projects/ProjectsPage').then((module) => ({ default: module.ProjectsPage })));
  const NewProjectPage = lazy(() => import('@/features/projects/NewProjectPage').then((module) => ({ default: module.NewProjectPage })));
  const ProjectPage = lazy(() => import('@/features/projects/ProjectPage').then((module) => ({ default: module.ProjectPage })));
  const SurveyPage = lazy(() => import('@/features/projects/SurveyPage').then((module) => ({ default: module.SurveyPage })));
  // Import de fichiers CAO (phase 3).
  const ImportPage = lazy(() => import('@/features/assets/ImportPage').then((module) => ({ default: module.ImportPage })));
  const AssetPage = lazy(() => import('@/features/assets/AssetPage').then((module) => ({ default: module.AssetPage })));
  const ClientProjectPage = lazy(() => import('@/features/client/ClientProjectPage').then((module) => ({ default: module.ClientProjectPage })));
  // Espace admin de la plateforme (phase 4) : la base refuse tout compte qui n'est pas l'administrateur.
  const AdminGate = lazy(() => import('@/features/admin/AdminGate').then((module) => ({ default: module.AdminGate })));
  const OverviewPage = lazy(() => import('@/features/admin/OverviewPage').then((module) => ({ default: module.OverviewPage })));
  const UsagePage = lazy(() => import('@/features/admin/UsagePage').then((module) => ({ default: module.UsagePage })));
  const AccountsPage = lazy(() => import('@/features/admin/AccountsPage').then((module) => ({ default: module.AccountsPage })));
  const OrganizationPage = lazy(() => import('@/features/admin/OrganizationPage').then((module) => ({ default: module.OrganizationPage })));
  const LogPage = lazy(() => import('@/features/admin/LogPage').then((module) => ({ default: module.LogPage })));
  return (
    <Route
      element={
        <Suspense fallback={<div className="fixed inset-0 bg-canvas" role="status" aria-label="Chargement" />}>
          <AccountGate />
        </Suspense>
      }
    >
      <Route path="connexion" element={<SignInPage />} />
      <Route path="atelier" element={<WorkshopPage />} />
      <Route path="reprise" element={<ImportLocalPage />} />
      <Route path="atelier/creations" element={<WorkshopCreationsPage />} />
      <Route path="projets" element={<ProjectsPage />} />
      <Route path="projets/nouveau" element={<NewProjectPage />} />
      <Route path="projets/:projectId" element={<ProjectPage />} />
      <Route path="projets/:projectId/releve" element={<SurveyPage />} />
      <Route path="import" element={<ImportPage />} />
      <Route path="import/:assetId" element={<AssetPage />} />
      <Route path="client/:projectId" element={<ClientProjectPage />} />
      <Route path="admin" element={<AdminGate />}>
        <Route index element={<OverviewPage />} />
        <Route path="consommation" element={<UsagePage />} />
        <Route path="comptes" element={<AccountsPage />} />
        <Route path="comptes/:orgId" element={<OrganizationPage />} />
        <Route path="journal" element={<LogPage />} />
      </Route>
    </Route>
  );
}
const ACCOUNT_ROUTES = import.meta.env.VITE_TARGET === 'saas' ? accountRoutes() : null;
// Fichiers importés : le moteur 3D apprend où lire leurs modèles. La démo n'en a pas.
if (import.meta.env.VITE_TARGET === 'saas') void import('@/features/assets/assetSource').then((module) => module.connectAssetSource());

/**
 * Routage par hash (`/#/produit/…`) : l'application reste déployable sur n'importe quel
 * hébergement statique (GitHub Pages, Netlify…) sans règle de réécriture côté serveur.
 */
export function App() {
  return (
    <ErrorBoundary>
      <HashRouter>
        <Routes>
          <Route
            path="ar"
            element={
              <Suspense fallback={<div className="fixed inset-0 bg-ink" role="status" aria-label="Chargement" />}>
                <ArPage />
              </Suspense>
            }
          />
          {ACCOUNT_ROUTES}
          <Route element={<AppShell />}>
            <Route index element={<CatalogPage />} />
            <Route path="produit/:productId" element={<ProductPage />} />
            <Route path="sur-mesure" element={<ConfiguratorPage />} />
            <Route path="sur-mesure/:modelId" element={<ConfiguratorPage />} />
            <Route path="debit" element={<CutListPage />} />
            <Route path="studio" element={<StudioPage />} />
            <Route path="creations" element={<CreationsPage />} />
            <Route path="galerie" element={<GalleryPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </HashRouter>
    </ErrorBoundary>
  );
}
