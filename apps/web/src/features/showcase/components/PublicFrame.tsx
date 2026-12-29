import type { Brand } from '@spacefit/contracts';
import { ChevronLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { initials } from '@/features/projects/format';
import { Halos } from '@/ui';
import { brandStyle, logoUrl } from '../brand';

interface PublicFrameProps {
  workshop: string;
  /** Adresse et marque de l'atelier : ses deux couleurs et son logo habillent la page. */
  slug: string;
  brand: Brand | null;
  caption?: string;
  /** Lien de retour affiché à droite de l'en-tête. */
  back?: { to: string; label: string };
  aside?: ReactNode;
  children: ReactNode;
}

/** Cadre des pages publiques d'un atelier : fond de halos, pastille de l'atelier, contenu. */
export function PublicFrame({ workshop, slug, brand, caption, back, aside, children }: PublicFrameProps) {
  const logo = logoUrl(slug, brand);
  return (
    <div className="sf-scene" style={brandStyle(brand)}>
      <Halos />
      <div className="mx-auto flex min-h-dvh w-full max-w-7xl flex-col gap-5 px-4 pt-4 pb-6 lg:gap-7 lg:px-10 lg:pt-7 lg:pb-10">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {logo ? (
              <img src={logo} alt="" className="size-11.5 shrink-0 rounded-2xl bg-white object-contain" />
            ) : (
              <span aria-hidden className="sf-brand-solid grid size-11.5 shrink-0 place-items-center rounded-2xl text-[0.8125rem] font-semibold">
                {initials(workshop)}
              </span>
            )}
            <span className="flex flex-col gap-px">
              <span className="text-[0.9375rem] font-semibold tracking-tight">{workshop}</span>
              {caption ? <span className="text-xs text-[var(--sf-muted)]">{caption}</span> : null}
            </span>
          </div>
          {back ? (
            <Link to={back.to} className="inline-flex min-h-11 items-center gap-2 text-sm font-medium">
              <ChevronLeft size={18} aria-hidden />
              {back.label}
            </Link>
          ) : (
            aside
          )}
        </header>
        {children}
      </div>
    </div>
  );
}
