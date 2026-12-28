import { ArrowUpRight, Box, ScanLine } from 'lucide-react';
import { Link } from 'react-router';
import { formatDimensions } from '@spacefit/core/units';
import { usePrefsStore } from '@/stores/prefsStore';
import { MANUFACTURERS } from '../data/manufacturers';
import type { Product } from '../data/types';
import heroSofa from '../hero/canape-aalto.webp';
import { FinishSwatch } from './FinishSwatch';

interface CatalogHeroProps {
  /** Meuble mis en avant : son image en grand est `hero/canape-aalto.webp`. */
  product: Product;
  count: number;
}

const CTA = 'relative inline-flex min-h-15 items-center gap-2.5 overflow-hidden rounded-full px-7 text-base font-medium';

/** Accueil du catalogue sur grand écran : très grand titre et un meuble présenté en grand. */
export function CatalogHero({ product, count }: CatalogHeroProps) {
  const unit = usePrefsStore((state) => state.unit);

  return (
    <header className="flex flex-wrap items-stretch gap-6 pt-3 max-lg:hidden">
      <div className="flex min-w-0 flex-[1_1_32rem] flex-col gap-6.5">
        <div className="flex max-w-130 justify-between text-[0.8125rem] leading-snug text-ink-soft">
          <span>
            catalogue
            <br />
            fabricants
          </span>
          <span className="text-center">
            chaque modèle aux cotes
            <br />
            exactes du fabricant
          </span>
          <span>
            ({count} {count > 1 ? 'meubles' : 'meuble'})
          </span>
        </div>
        <h1 className="sf-display -ml-1.5 text-[clamp(3.5rem,8.3vw,7.5rem)]">
          <span>du mobilier</span>
          <span>aux cotes</span>
          <span>
            réelles
            <span aria-hidden className="sf-star">
              *
            </span>
          </span>
        </h1>
        <p className="max-w-108 text-[1.0625rem] leading-normal text-ink-soft">
          Indiquez la place dont vous disposez, puis essayez le meuble dans votre pièce, à l’échelle 1:1.
        </p>
        <div className="flex flex-wrap gap-2.5">
          <Link to={`/ar?produit=${product.id}`} className={`sf-glass-dark sf-rise ${CTA}`} style={{ animationDelay: '0.45s' }}>
            <span aria-hidden className="sf-sheen" />
            <ScanLine size={19} aria-hidden />
            Essayer chez moi
          </Link>
          <Link to="/studio" className={`sf-glass sf-rise ${CTA}`} style={{ animationDelay: '0.52s' }}>
            <Box size={19} aria-hidden />
            Créer dans le Studio
          </Link>
        </div>
      </div>

      <div className="relative min-h-125 min-w-0 flex-[1_1_35rem]">
        <span
          aria-hidden
          className="sf-fade absolute right-0 bottom-8.5 left-[6%] h-13.5 rounded-full bg-[radial-gradient(closest-side,rgb(0_0_0/0.22),transparent)]"
          style={{ animationDelay: '0.5s' }}
        />
        <img src={heroSofa} alt={`${product.kind} ${product.name}, rendu 3D`} className="sf-settle absolute -right-7 bottom-1.5 w-[102%] max-w-none object-contain" draggable={false} />
        <Link
          to={`/produit/${product.id}`}
          className="sf-glass sf-rise absolute top-2 left-[4%] flex w-54 flex-col gap-2.5 rounded-[1.75rem] p-4"
          style={{ animationDelay: '0.55s' }}
        >
          <span className="sf-glass-dark self-start rounded-full px-3.5 py-1.5 text-xs font-medium">{MANUFACTURERS[product.manufacturerId].name}</span>
          <span className="text-[1.375rem] leading-tight font-semibold tracking-[-0.03em]">
            {product.kind.split(' ')[0]} {product.name}
          </span>
          <span className="flex items-center gap-1.5" aria-label={`${product.finishes.length} finitions`}>
            {product.finishes.map((finish) => (
              <FinishSwatch key={finish.id} finish={finish} size={12} />
            ))}
          </span>
          <span className="flex items-center justify-between">
            <span className="text-sm text-ink-soft">{formatDimensions(product.dimensions, unit)}</span>
            <span aria-hidden className="grid size-9 place-items-center rounded-xl bg-white/70">
              <ArrowUpRight size={16} />
            </span>
          </span>
        </Link>
        <div className="sf-fade absolute top-37.5 right-[9%] flex items-center gap-1.5" style={{ animationDelay: '1.1s' }}>
          <span aria-hidden className="relative size-3.5">
            <span className="sf-ping absolute inset-0 rounded-full bg-white" />
            <span className="absolute inset-0.5 rounded-full border-[2.5px] border-ink bg-white" />
          </span>
          <span className="sf-glass rounded-lg px-2.5 py-1 text-xs font-medium">Échelle 1:1</span>
        </div>
      </div>
    </header>
  );
}
