import { ArrowUpRight } from 'lucide-react';
import { Link } from 'react-router';
import { formatDimensions } from '@spacefit/core/units';
import { formatPrice } from '@/lib/format';
import { usePrefsStore } from '@/stores/prefsStore';
import { MANUFACTURERS } from '../data/manufacturers';
import type { Product } from '../data/types';
import { useThumbnail } from '../hooks/useThumbnail';
import { FinishSwatch } from './FinishSwatch';

interface ProductCardProps {
  product: Product;
}

export function ProductCard({ product }: ProductCardProps) {
  const unit = usePrefsStore((state) => state.unit);
  const thumbnail = useThumbnail(product, product.finishes[0]);
  const manufacturer = MANUFACTURERS[product.manufacturerId];

  return (
    <Link
      to={`/produit/${product.id}`}
      className="group flex flex-col overflow-hidden rounded-card border border-line bg-surface shadow-card transition duration-200 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-float"
    >
      <div className="relative aspect-4/3 bg-linear-to-b from-sunken/40 to-sunken">
        {thumbnail ? (
          <img
            src={thumbnail}
            alt={`${product.kind} ${product.name} — rendu 3D`}
            className="size-full object-contain transition duration-300 group-hover:scale-[1.03]"
            draggable={false}
          />
        ) : (
          <div className="size-full animate-pulse bg-sunken" aria-hidden />
        )}
        <span className="absolute top-3 left-3 rounded-full bg-surface/90 px-2.5 py-1 text-xs font-semibold text-ink-soft backdrop-blur">
          {manufacturer.name}
        </span>
        <span className="absolute top-3 right-3 grid size-9 place-items-center rounded-full bg-ink text-white opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100">
          <ArrowUpRight size={18} aria-hidden />
        </span>
      </div>

      <div className="flex flex-1 flex-col gap-3 p-4">
        <div>
          <p className="text-xs font-medium text-muted">{product.kind}</p>
          <h3 className="text-lg leading-tight font-bold tracking-tight">{product.name}</h3>
        </div>

        <p className="text-sm font-semibold text-ink-soft">
          {formatDimensions(product.dimensions, unit)}
          <span className="ml-1.5 font-normal text-muted">L × P × H</span>
        </p>

        <div className="mt-auto flex items-center justify-between pt-1">
          <span className="text-base font-bold">{formatPrice(product.priceEUR)}</span>
          <span className="flex items-center gap-1" aria-label={`${product.finishes.length} finitions`}>
            {product.finishes.map((finish) => (
              <FinishSwatch key={finish.id} finish={finish} />
            ))}
          </span>
        </div>
      </div>
    </Link>
  );
}
