import { ArrowUpRight } from 'lucide-react';
import { Link } from 'react-router';
import type { PlacementCheck } from '@spacefit/core/fit';
import { formatDimensions } from '@spacefit/core/units';
import { formatPrice } from '@/lib/format';
import { cn } from '@/lib/cn';
import { usePrefsStore } from '@/stores/prefsStore';
import { MANUFACTURERS } from '../data/manufacturers';
import type { Product } from '../data/types';
import { useThumbnail } from '../hooks/useThumbnail';
import { FinishSwatch } from './FinishSwatch';
import { VerdictChip } from './VerdictChip';

interface ProductCardProps {
  product: Product;
  /** Verdict d'encombrement pour l'emplacement saisi ; `null` si aucune cote n'est renseignée. */
  placement: PlacementCheck | null;
  /** Rang dans la grille : décale l'animation d'entrée. */
  index?: number;
  className?: string;
}

export function ProductCard({ product, placement, index = 0, className }: ProductCardProps) {
  const unit = usePrefsStore((state) => state.unit);
  const thumbnail = useThumbnail(product, product.finishes[0]);
  const manufacturer = MANUFACTURERS[product.manufacturerId];

  return (
    <Link
      to={`/produit/${product.id}`}
      className={cn('sf-card sf-rise group flex flex-col rounded-card p-1.5 transition-shadow duration-200 hover:shadow-float sm:p-2', className)}
      style={{ animationDelay: `${0.15 + 0.05 * Math.min(index, 8)}s` }}
    >
      <div className="relative h-28 rounded-[1.4rem] bg-white/35 px-3 pt-9 pb-2 sm:h-58 sm:rounded-3xl sm:px-5 sm:pt-12 sm:pb-3.5">
        {thumbnail ? (
          <img
            src={thumbnail}
            alt={`${product.kind} ${product.name}, rendu 3D`}
            className="size-full object-contain transition duration-300 group-hover:scale-[1.04]"
            draggable={false}
          />
        ) : (
          <div className="size-full animate-pulse rounded-2xl bg-white/40" aria-hidden />
        )}
        <span className="absolute top-2.5 left-2.5 inline-flex h-7.5 items-center rounded-full bg-ink/85 px-2.5 text-xs font-medium text-white max-sm:hidden">
          {manufacturer.name}
        </span>
        {placement && <VerdictChip placement={placement} className="absolute top-2 left-2 max-sm:h-6.5 max-sm:text-[0.6875rem] sm:top-2.5 sm:right-2.5 sm:left-auto" />}
      </div>

      <div className="flex flex-1 flex-col gap-1.5 px-2 pt-2.5 pb-1.5 sm:gap-3 sm:px-2.5 sm:pt-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs text-muted max-sm:hidden">{product.kind}</p>
            <h3 className="text-base leading-tight font-semibold tracking-[-0.02em] sm:text-2xl sm:tracking-[-0.035em]">{product.name}</h3>
          </div>
          <span className="text-[0.9375rem] font-medium tracking-[-0.03em] whitespace-nowrap sm:text-xl">{formatPrice(product.priceEUR)}</span>
        </div>

        <div className="mt-auto flex items-end justify-between gap-2">
          <div className="flex flex-col gap-1.5 sm:gap-2">
            <span className="text-xs whitespace-nowrap text-muted sm:text-[0.8125rem] sm:text-ink-soft">{formatDimensions(product.dimensions, unit)}</span>
            <span className="flex items-center gap-1.5" aria-label={`${product.finishes.length} finitions`}>
              {product.finishes.map((finish) => (
                <FinishSwatch key={finish.id} finish={finish} size={12} />
              ))}
            </span>
          </div>
          <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-2xl bg-white/70 transition-colors group-hover:bg-ink group-hover:text-white max-sm:hidden">
            <ArrowUpRight size={18} />
          </span>
        </div>
      </div>
    </Link>
  );
}