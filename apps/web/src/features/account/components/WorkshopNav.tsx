import { Box, FolderKanban, LayoutGrid, MessageSquareQuote, PencilRuler, Plus, ScanLine, Store, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router';
import { cn } from '@/lib/cn';
import { ACCOUNT_TEXT as T } from '../messages';
import { useSessionStore } from '../sessionStore';

interface WorkshopNavProps {
  current: 'creations' | 'projects' | 'showcase' | 'quotes';
}

/**
 * En-tête des écrans de l'atelier : logo, navigation, pastille de l'atelier (déconnexion).
 * Téléphone : pilule fixée en bas. Grand écran : la même barre, dans l'en-tête, avec ses libellés.
 */
export function WorkshopNav({ current }: WorkshopNavProps) {
  const organization = useSessionStore((state) => state.organizations[0]);
  const signOut = useSessionStore((state) => state.signOut);
  const initials = (organization?.name ?? '')
    .split(/\s+/)
    .map((word) => word[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <header className="flex items-center justify-between">
      <svg role="img" aria-label="SpaceFit" width="34" height="34" viewBox="0 0 34 34">
        <path d="M9 3h22v22l-6 6H3V9z" fill="currentColor" />
        <path d="M12 12h10v10H12z" fill="var(--sf-ground)" />
      </svg>
      <nav
        aria-label="Navigation principale"
        className="sf-glass-strong fixed inset-x-4 bottom-4 z-10 mx-auto flex h-15.5 max-w-md items-center justify-between rounded-full px-2 lg:static lg:mx-0 lg:h-14.5 lg:max-w-none lg:gap-1 lg:px-1.5"
      >
        <NavIcon to="/atelier/creations" icon={Box} label={T.navCreations} current={current === 'creations'} />
        <NavIcon to="/projets" icon={FolderKanban} label={T.navProjects} current={current === 'projects'} />
        <NavIcon to="/vitrine" icon={Store} label={T.navShowcase} current={current === 'showcase'} />
        <NavIcon to="/demandes" icon={MessageSquareQuote} label={T.navQuotes} current={current === 'quotes'} />
        <Link to="/studio?nouveau=1" className="inline-flex h-11.5 items-center gap-1.5 rounded-full bg-white px-4 text-[0.8125rem] font-medium">
          <Plus size={16} aria-hidden />
          {T.create}
        </Link>
        <NavIcon to="/" icon={LayoutGrid} label={T.navCatalog} wideOnly />
        <NavIcon to="/ar" icon={ScanLine} label={T.navTry} wideOnly />
        <NavIcon to="/studio" icon={PencilRuler} label={T.navStudio} />
      </nav>
      <button
        type="button"
        onClick={() => void signOut()}
        aria-label={T.workshopMenu(organization?.name ?? '')}
        title={organization?.name}
        className="sf-glass-dark grid size-11.5 place-items-center rounded-2xl text-[0.8125rem] font-semibold"
      >
        {initials}
      </button>
    </header>
  );
}

interface NavIconProps {
  to: string;
  icon: LucideIcon;
  label: string;
  current?: boolean;
  /** Absent de la barre du téléphone, où la place manque. */
  wideOnly?: boolean;
}

function NavIcon({ to, icon: Icon, label, current = false, wideOnly = false }: NavIconProps) {
  return (
    <Link
      to={to}
      aria-label={label}
      aria-current={current ? 'page' : undefined}
      title={label}
      className={cn('inline-flex h-11.5 min-w-11.5 items-center justify-center gap-2 rounded-full text-sm font-medium lg:px-4', current && 'sf-glass-dark', wideOnly && 'max-lg:hidden')}
    >
      <Icon size={20} aria-hidden />
      <span aria-hidden className="max-lg:hidden">
        {label}
      </span>
    </Link>
  );
}
