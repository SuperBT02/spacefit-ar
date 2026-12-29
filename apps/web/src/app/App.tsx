import { lazy, Suspense, type ReactElement } from 'react';
import { HashRouter, Route, Routes } from 'react-router';
import { CatalogPage } from '@/features/catalog/CatalogPage';
import { ErrorBoundary } from './ErrorBoundary';
import { AppShell } from './layout/AppShell';
import { NotFoundPage } from './pages/NotFoundPage';
import { resolveTenant } from '@/lib/tenant';
import { RequireAccess } from './RequireAccess';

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
  // Vitrine publique et demandes de devis (phase 4) : côté atelier, puis pages ouvertes à tous.
  const ShowcaseManagePage = lazy(() => import('@/features/showcase/ShowcaseManagePage').then((module) => ({ default: module.ShowcaseManagePage })));
  const QuotesPage = lazy(() => import('@/features/showcase/QuotesPage').then((module) => ({ default: module.QuotesPage })));
  const MaterialsPage = lazy(() => import('@/features/showcase/MaterialsPage').then((module) => ({ default: module.MaterialsPage })));
  const BrandingPage = lazy(() => import('@/features/showcase/BrandingPage').then((module) => ({ default: module.BrandingPage })));
  const PublicShowcasePage = lazy(() => import('@/features/showcase/PublicShowcasePage').then((module) => ({ default: module.PublicShowcasePage })));
  const PublicItemPage = lazy(() => import('@/features/showcase/PublicItemPage').then((module) => ({ default: module.PublicItemPage })));
  const PublicQuotePage = lazy(() => import('@/features/showcase/PublicQuotePage').then((module) => ({ default: module.PublicQuotePage })));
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
      <Route path="vitrine" element={<ShowcaseManagePage />} />
      <Route path="demandes" element={<QuotesPage />} />
      <Route path="atelier/marque" element={<BrandingPage />} />
      <Route path="atelier/matieres" element={<MaterialsPage />} />
      <Route path="v/:slug" element={<PublicShowcasePage />} />
      <Route path="v/:slug/:itemId" element={<PublicItemPage />} />
      <Route path="devis/:token" element={<PublicQuotePage />} />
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

/**
 * Cible saas, servie sous l'adresse d'un atelier (son sous-domaine ou son domaine propre) :
 * l'accueil est SA vitrine, pas le catalogue de la plateforme (EF-42).
 */
function tenantHome(): ReactElement | null {
  const tenant = resolveTenant(window.location.hostname, import.meta.env.VITE_BASE_DOMAIN);
  if (!tenant) return null;
  const TenantShowcasePage = lazy(() => import('@/features/showcase/TenantShowcasePage').then((module) => ({ default: module.TenantShowcasePage })));
  return (
    <Suspense fallback={<div className="fixed inset-0 bg-canvas" role="status" aria-label="Chargement" />}>
      <TenantShowcasePage tenant={tenant} />
    </Suspense>
  );
}
const TENANT_HOME = import.meta.env.VITE_TARGET === 'saas' ? tenantHome() : null;

/** Guide de première connexion : il suit le compte, donc la cible saas seulement. */
function guideParts() {
  return {
    Host: lazy(() => import('@/features/guide/GuideHost').then((module) => ({ default: module.GuideHost }))),
    Gate: lazy(() => import('@/features/guide/GuideGate').then((module) => ({ default: module.GuideGate }))),
  };
}
const GUIDE = import.meta.env.VITE_TARGET === 'saas' ? guideParts() : null;
// Fichiers importés : le moteur 3D apprend où lire leurs modèles. La démo n'en a pas.
if (import.meta.env.VITE_TARGET === 'saas') void import('@/features/assets/assetSource').then((module) => module.connectAssetSource());
// La session est suivie dès l'ouverture : elle dit qui regarde (visiteur, client invité, artisan).
if (import.meta.env.VITE_TARGET === 'saas') void import('@/features/account/sessionStore').then((module) => module.useSessionStore.getState().start());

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
                <RequireAccess need="guest">
                  {/* Un artisan qui n'a jamais ouvert l'essai lit son guide AVANT que la caméra démarre. */}
                  {GUIDE ? (
                    <GUIDE.Gate page="ar">
                      <ArPage />
                    </GUIDE.Gate>
                  ) : (
                    <ArPage />
                  )}
                </RequireAccess>
              </Suspense>
            }
          />
          {ACCOUNT_ROUTES}
          {TENANT_HOME ? <Route index element={TENANT_HOME} /> : null}
          <Route element={<AppShell />}>
            <Route index element={<CatalogPage />} />
            <Route path="produit/:productId" element={<ProductPage />} />
            <Route path="sur-mesure" element={<RequireAccess need="member"><ConfiguratorPage /></RequireAccess>} />
            <Route path="sur-mesure/:modelId" element={<RequireAccess need="member"><ConfiguratorPage /></RequireAccess>} />
            <Route path="debit" element={<RequireAccess need="member"><CutListPage /></RequireAccess>} />
            <Route path="studio" element={<RequireAccess need="member"><StudioPage /></RequireAccess>} />
            <Route path="creations" element={<RequireAccess need="member"><CreationsPage /></RequireAccess>} />
            <Route path="galerie" element={<RequireAccess need="member"><GalleryPage /></RequireAccess>} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
        {GUIDE ? (
          <Suspense fallback={null}>
            <GUIDE.Host />
          </Suspense>
        ) : null}
      </HashRouter>
    </ErrorBoundary>
  );
}
