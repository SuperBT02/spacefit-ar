import { Settings2 } from 'lucide-react';
import { Suspense, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { cn } from '@/lib/cn';
import { NAV_ITEMS } from './navigation';
import { QualitySettings } from './QualitySettings';

/** Coquille de l'application : en-tête + navigation desktop, barre d'onglets sur mobile. */
export function AppShell() {
  const { pathname } = useLocation();
  // Une fiche produit appartient au catalogue : l'onglet reste allumé.
  const inCatalog = pathname === '/' || pathname.startsWith('/produit/') || pathname.startsWith('/sur-mesure');
  const [settingsOpen, setSettingsOpen] = useState(false);

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-30 border-b border-line/80 bg-canvas/85 backdrop-blur-md print:hidden">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <Link to="/" className="flex items-center gap-2.5" aria-label="SpaceFit AR — accueil">
            <Logo />
            <span className="text-lg font-extrabold tracking-tight">
              SpaceFit <span className="font-semibold text-brand">AR</span>
            </span>
          </Link>

          <nav aria-label="Navigation principale" className="ml-auto hidden md:block">
            <ul className="flex items-center gap-1">
              {NAV_ITEMS.map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    {...(item.end !== undefined && { end: item.end })}
                    className={({ isActive }) =>
                      cn(
                        'inline-flex min-h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold transition-colors',
                        isActive || (item.to === '/' && inCatalog)
                          ? 'bg-ink text-white'
                          : 'text-ink-soft hover:bg-sunken hover:text-ink',
                      )
                    }
                  >
                    <item.icon size={16} aria-hidden />
                    {item.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="Réglages d’affichage 3D"
            title="Qualité graphique et ambiance"
            className="grid size-11 shrink-0 place-items-center rounded-full border border-line bg-surface text-ink-soft transition-colors hover:border-line-strong hover:text-ink"
          >
            <Settings2 size={19} aria-hidden />
          </button>
        </div>
      </header>
      <QualitySettings open={settingsOpen} onClose={() => setSettingsOpen(false)} />

      <main className="flex-1 pb-20 md:pb-0 print:pb-0">
        <Suspense fallback={<PageFallback />}>
          <Outlet />
        </Suspense>
      </main>

      <nav
        aria-label="Navigation principale"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 pb-safe backdrop-blur-md md:hidden print:hidden"
      >
        <ul className="grid grid-cols-5">
          {NAV_ITEMS.map((item) => (
            <li key={item.to}>
              <NavLink
                to={item.to}
                {...(item.end !== undefined && { end: item.end })}
                className={({ isActive }) =>
                  cn(
                    'flex h-16 flex-col items-center justify-center gap-1 text-[0.6875rem] font-semibold transition-colors',
                    isActive || (item.to === '/' && inCatalog) ? 'text-brand' : 'text-muted',
                  )
                }
              >
                <item.icon size={22} aria-hidden />
                {item.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

function Logo() {
  return (
    <svg viewBox="0 0 32 32" className="size-8" aria-hidden>
      <rect width="32" height="32" rx="9" className="fill-brand" />
      <path
        d="M16 6.5 24.5 11v10L16 25.5 7.5 21V11ZM7.5 11 16 15.5 24.5 11M16 15.5v10"
        fill="none"
        strokeWidth="1.8"
        strokeLinejoin="round"
        className="stroke-canvas"
      />
    </svg>
  );
}

function PageFallback() {
  return (
    <div className="grid min-h-[50dvh] place-items-center" role="status" aria-label="Chargement">
      <span className="size-8 animate-spin rounded-full border-[3px] border-line border-t-brand" />
    </div>
  );
}
