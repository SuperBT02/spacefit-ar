import { ArrowUpRight } from 'lucide-react';
import { Link } from 'react-router';
import bookcase from '../thumbnails/bibliotheque-trame.webp';

/** Carte sombre de la grille : renvoie vers les modèles réglables au centimètre. */
export function PromoCard() {
  return (
    <Link
      to="/sur-mesure"
      className="sf-glass-dark sf-rise relative col-span-2 flex min-h-64 flex-col justify-between gap-4 overflow-hidden rounded-card p-5 sm:p-7"
      style={{ animationDelay: '0.1s' }}
    >
      <img src={bookcase} alt="" className="absolute -right-6 -bottom-4 h-[78%] w-auto object-contain sm:right-2 sm:h-[92%]" draggable={false} />
      <span className="self-start rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-ink">Modèles réglables</span>
      <span className="relative flex max-w-[58%] flex-col gap-3 sm:max-w-80">
        <span className="text-2xl leading-[1.02] font-medium tracking-[-0.045em] sm:text-[2.375rem]">
          Trame, Rive et Banquet à vos cotes exactes
          <span aria-hidden className="sf-star">
            *
          </span>
        </span>
        <span className="text-sm leading-normal text-white/78 max-sm:hidden">
          Largeur, hauteur, travées, tablettes : la 3D suit chaque réglage, avec le verdict d’encombrement et la fiche de débit.
        </span>
      </span>
      <span aria-hidden className="relative hidden max-w-80 items-center gap-3.5 sm:flex">
        <span className="text-xs text-white/78">Largeur</span>
        <span className="relative h-1 flex-1 rounded-full bg-white/22">
          <span className="absolute inset-y-0 left-0 w-[58%] rounded-full bg-white" />
          <span className="absolute top-1/2 left-[58%] size-4 -translate-1/2 rounded-full bg-white shadow-[0_0_0_5px_rgb(255_255_255/0.18)]" />
        </span>
        <span className="text-xl font-medium tracking-[-0.03em]">
          160<sup className="text-[0.6875rem]"> cm</sup>
        </span>
      </span>
      <span className="relative inline-flex h-12 items-center gap-3 self-start rounded-full bg-white pr-2 pl-5 text-sm font-semibold text-ink">
        Régler un modèle
        <span aria-hidden className="grid size-8.5 place-items-center rounded-full bg-ink text-white">
          <ArrowUpRight size={15} strokeWidth={2} />
        </span>
      </span>
    </Link>
  );
}
