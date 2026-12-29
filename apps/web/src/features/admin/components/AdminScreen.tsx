import { LogOut } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { useSessionStore } from '@/features/account/sessionStore';
import { cn } from '@/lib/cn';
import { Halos } from '@/ui';
import { ADMIN_TEXT as T } from '../messages';

export type AdminSection = 'overview' | 'usage' | 'accounts' | 'log';

const SECTIONS: readonly (readonly [AdminSection, string, string])[] = [
  ['overview', '/admin', T.navOverview],
  ['usage', '/admin/consommation', T.navUsage],
  ['accounts', '/admin/comptes', T.navAccounts],
  ['log', '/admin/journal', T.navLog],
];

/** Cadre des écrans admin : fond de halos, en-tête, navigation entre les quatre sections. */
export function AdminScreen({ current, children }: { current: AdminSection; children: ReactNode }) {
  const email = useSessionStore((state) => state.email);
  const signOut = useSessionStore((state) => state.signOut);
  const navigate = useNavigate();
  return (
    <div className="sf-scene">
      <Halos />
      <main className="mx-auto flex min-h-dvh w-full max-w-7xl flex-col gap-6 px-5 pb-12 pt-5 lg:px-10 lg:pt-7">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span aria-hidden className="sf-glass-dark grid size-11.5 place-items-center rounded-2xl text-[0.8125rem] font-semibold">
              SF
            </span>
            <span className="flex flex-col">
              <span className="text-[0.9375rem] font-semibold tracking-tight">{T.brand}</span>
              <span className="text-xs text-[var(--sf-muted)]">{email}</span>
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <nav aria-label={T.brand} className="sf-glass flex flex-wrap gap-0.5 rounded-full p-1.5">
              {SECTIONS.map(([key, to, label]) => (
                <Link
                  key={key}
                  to={to}
                  aria-current={current === key ? 'page' : undefined}
                  className={cn('inline-flex min-h-11 items-center rounded-full px-4 text-sm font-medium', current === key && 'sf-glass-dark')}
                >
                  {label}
                </Link>
              ))}
            </nav>
            <button
              type="button"
              onClick={() => void signOut().then(() => navigate('/connexion', { replace: true }))}
              aria-label={T.signOut}
              title={T.signOut}
              className="sf-glass grid size-11.5 place-items-center rounded-full"
            >
              <LogOut size={18} aria-hidden />
            </button>
          </div>
        </header>
        {children}
        <p className="text-xs leading-snug text-[var(--sf-muted)]">{T.exampleFree}</p>
      </main>
    </div>
  );
}
