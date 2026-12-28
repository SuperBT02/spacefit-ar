import { ScanLine } from 'lucide-react';
import { Link } from 'react-router';
import type { PlacementCheck } from '@spacefit/core/fit';
import { formatDimensions } from '@spacefit/core/units';
import { formatPrice } from '@/lib/format';
import { usePrefsStore } from '@/stores/prefsStore';
import { MANUFACTURERS } from '../data/manufacturers';
import type { Product } from '../data/types';
import { useThumbnail } from '../hooks/useThumbnail';
import { FinishSwatch } from './FinishSwatch';
import { VerdictChip } from './VerdictChip';

interface FeaturedCardProps {
  product: Product;
  placement: PlacementCheck | null;
}

/** Sur téléphone, le premier meuble de la liste est présenté en grand, avec l'essai à l'échelle 1:1. */
export function FeaturedCard({ product, placement }: FeaturedCardProps) {
  const unit = usePrefsStore((state) => state.unit);
  const thumbnail = useThumbnail(product, product.finishes[0]);

  return (
    <article className="sf-glass sf-rise relative flex flex-col gap-0.5 rounded-[1.875rem] p-1.5" style={{ animationDelay: '0.15s' }}>
      <Link to={`/produit/${product.id}`} className="flex flex-col gap-0.5 rounded-[1.6rem]">
        <span className="flex items-start justify-between gap-3 px-3 pt-2.5">
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-xl font-medium tracking-[-0.03em]">
              {product.kind.split(' ')[0]} {product.name}
              <span aria-hidden className="sf-star">
                *
              </span>
            </span>
            <span className="text-xs text-muted">
              {MANUFACTURERS[product.manufacturerId].name} · {formatDimensions(product.dimensions, unit)}
            </span>
          </span>
          <span className="text-xl font-medium tracking-[-0.03em] whitespace-nowrap">{formatPrice(product.priceEUR)}</span>
        </span>
        <span className="relative block h-44">
          <span aria-hidden className="absolute inset-x-16 bottom-1.5 h-6.5 rounded-full bg-[radial-gradient(closest-side,rgb(0_0_0/0.2),transparent)]" />
          {thumbnail && (
            <img src={thumbnail} alt={`${product.kind} ${product.name}, rendu 3D`} className="sf-settle absolute inset-x-0 bottom-0 mx-auto h-full w-auto object-contain" draggable={false} />
          )}
          <span className="absolute bottom-2.5 left-2.5 flex items-center gap-1.5" aria-label={`${product.finishes.length} finitions`}>
            {product.finishes.map((finish) => (
              <FinishSwatch key={finish.id} finish={finish} size={12} />
            ))}
          </span>
          {placement && <VerdictChip placement={placement} className="absolute top-3 left-2.5 h-6.5 text-[0.6875rem]" />}
        </span>
      </Link>
      <Link
        to={`/ar?produit=${product.id}`}
        aria-label={`Essayer ${product.name} chez moi, à l’échelle 1:1`}
        className="sf-glass absolute right-4 bottom-4 grid size-11.5 place-items-center rounded-2xl"
      >
        <ScanLine size={20} aria-hidden />
      </Link>
    </article>
  );
}