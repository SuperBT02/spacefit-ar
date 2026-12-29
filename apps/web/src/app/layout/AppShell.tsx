import { Settings2, UserRound } from 'lucide-react';
import { Suspense, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { cn } from '@/lib/cn';
import { allows, useAccessStore } from '@/stores/accessStore';
import { Halos, Logo } from '@/ui';
import { NAV_ITEMS, type NavItem } from './navigation';
import { QualitySettings } from './QualitySettings';

/** La démo n'a pas de compte : l'entrée de l'atelier n'existe que dans la cible saas. */
const HAS_ACCOUNTS = import.meta.env.VITE_TARGET === 'saas';

/**
 * Coquille de l'application : fond de halos, barre en verre flottante en haut sur ordinateur,
 * pilule de navigation en bas sur téléphone. Le Studio occupe tout l'écran et porte ses
 * propres commandes : la coquille ne lui ajoute que le fond.
 */
export function AppShell() {
  const { pathname } = useLocation();
  // Une fiche produit appartient au catalogue : l'onglet reste allumé.
  const inCatalog = pathname === '/' || pathname.startsWith('/produit/');
  const immersive = pathname === '/studio';
  const [settingsOpen, setSettingsOpen] = useState(false);
  const isCurrent = (item: NavItem, isActive: boolean) => isActive || (item.to === '/' && inCatalog);
  // Cible saas : un visiteur sans compte ne voit que le catalogue ; un client invité a aussi l'essai.
  const level = useAccessStore((state) => state.level);
  const items = NAV_ITEMS.filter((item) => allows(level, item.need ?? 'visitor'));

  return (
    <div className="sf-scene flex flex-col">
      <Halos />
      {!immersive && (
        <header className="sticky top-0 z-30 px-4 pt-4 sm:px-6 lg:px-10 print:hidden">
          <div className="sf-glass-strong sf-rise mx-auto flex min-h-16 max-w-330 items-center justify-between gap-3 rounded-full py-2 pr-2.5 pl-5">
            <Link to="/" className="flex items-center gap-2.5" aria-label="SpaceFit, accueil">
              <Logo />
              <span className="text-2xl leading-none font-extrabold tracking-[-0.07em]">spacefit</span>
            </Link>

            <nav aria-label="Navigation principale" className="hidden md:block">
              <ul className="flex items-center gap-0.5">
                {items.map((item) => (
                  <li key={item.to} className={cn(item.wideOnly && 'max-lg:hidden')}>
                    <NavLink
                      to={item.to}
                      {...(item.end !== undefined && { end: item.end })}
                      className={({ isActive }) =>
                        cn(
                          'inline-flex min-h-11.5 items-center rounded-full px-4 text-sm font-medium whitespace-nowrap transition-colors',
                          isCurrent(item, isActive) ? 'sf-glass-dark' : 'text-ink hover:bg-ink/6',
                        )
                      }
                    >
                      {item.label}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </nav>

            <div className="flex shrink-0 items-center gap-2">
              {/* Cible saas : l'entrée de l'atelier, qui mène à la connexion sans session. Visible sur téléphone aussi. */}
              {HAS_ACCOUNTS && (
                <Link
                  to="/atelier"
                  aria-label="Mon atelier, connexion"
                  title="Mon atelier"
                  className="inline-flex min-h-11.5 items-center gap-2 sf-glass-dark rounded-full px-3.5 text-sm font-semibold transition-opacity hover:opacity-90"
                >
                  <UserRound size={19} aria-hidden />
                  <span className="max-sm:sr-only">Mon atelier</span>
                </Link>
              )}
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                aria-label="Réglages d’affichage 3D"
                title="Qualité graphique et ambiance"
                className="grid size-11.5 shrink-0 place-items-center rounded-full bg-ink/6 text-ink transition-colors hover:bg-ink/12"
              >
                <Settings2 size={19} aria-hidden />
              </button>
            </div>
          </div>
        </header>
      )}
      <QualitySettings open={settingsOpen} onClose={() => setSettingsOpen(false)} />

      <main className={cn('flex-1', !immersive && 'pb-28 md:pb-0 print:pb-0')}>
        <Suspense fallback={<PageFallback />}>
          <Outlet />
        </Suspense>
      </main>

      {!immersive && items.length > 1 && (
        <nav
          aria-label="Navigation principale"
          className="sf-glass-strong fixed inset-x-4 z-30 mx-auto max-w-md rounded-full px-2 md:hidden print:hidden"
          style={{ bottom: 'calc(1rem + env(safe-area-inset-bottom))' }}
        >
          <ul className="flex h-15.5 items-center justify-between">
            {items.filter((item) => !item.wideOnly).map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  {...(item.end !== undefined && { end: item.end })}
                  aria-label={item.label}
                  title={item.label}
                  className={({ isActive }) =>
                    cn('grid size-11.5 place-items-center rounded-full transition-colors', isCurrent(item, isActive) ? 'sf-glass-dark' : 'text-ink')
                  }
                >
                  <item.icon size={20} aria-hidden />
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </div>
  );
}

function PageFallback() {
  return (
    <div className="grid min-h-[50dvh] place-items-center" role="status" aria-label="Chargement">
      <span className="size-8 animate-spin rounded-full border-[3px] border-line border-t-brand" />
    </div>
  );
}
