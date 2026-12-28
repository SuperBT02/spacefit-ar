import { useMemo, useState } from 'react';
import { checkPlacement } from '@spacefit/core/fit';
import { toFitSpace, useFitStore } from '@/stores/fitStore';
import { Button } from '@/ui';
import { CatalogFilters } from './components/CatalogFilters';
import { CatalogHero } from './components/CatalogHero';
import { FeaturedCard } from './components/FeaturedCard';
import { ProductCard } from './components/ProductCard';
import { PromoCard } from './components/PromoCard';
import { SlotBar } from './components/SlotBar';
import { PRODUCTS } from './data/products';
import { filterProducts } from './filterProducts';
import { useCatalogFilters } from './hooks/useCatalogFilters';

/** Meuble présenté en grand en tête du catalogue (son image large est dans `hero/`). */
const HERO_PRODUCT = PRODUCTS[0];

export function CatalogPage() {
  const { filters, setFilter, resetFilters } = useCatalogFilters();
  const space = useFitStore((state) => state.space);
  const [fitsOnly, setFitsOnly] = useState(false);

  // Chaque meuble reçoit le verdict de l'emplacement saisi : le même calcul que sur sa fiche.
  const rows = useMemo(() => {
    const fitSpace = toFitSpace(space);
    return filterProducts(PRODUCTS, filters).map((product) => ({ product, placement: checkPlacement(product.dimensions, fitSpace) }));
  }, [filters, space]);
  const fitting = rows.filter((row) => row.placement !== null && row.placement.status !== 'no').length;
  const visible = fitsOnly ? rows.filter((row) => row.placement === null || row.placement.status !== 'no') : rows;
  const [featured] = visible;

  const reset = () => {
    resetFilters();
    setFitsOnly(false);
  };

  return (
    <div className="mx-auto flex w-full max-w-350 flex-col gap-3.5 px-4 pt-5 pb-10 sm:px-6 lg:gap-7 lg:px-10 lg:pb-18">
      {HERO_PRODUCT && <CatalogHero product={HERO_PRODUCT} count={PRODUCTS.length} />}
      <h1 className="sf-title text-[2.125rem] lg:hidden">
        <span>Du mobilier</span>
        <span>
          aux cotes réelles
          <span aria-hidden className="sf-star">
            *
          </span>
        </span>
      </h1>

      <div className="flex flex-col gap-3.5 lg:flex-col-reverse lg:gap-7">
        <CatalogFilters filters={filters} onChange={setFilter} onReset={reset} />
        <SlotBar fitting={fitting} total={rows.length} fitsOnly={fitsOnly} onFitsOnlyChange={setFitsOnly} />
      </div>

      <p className="sr-only" aria-live="polite">
        {visible.length} {visible.length > 1 ? 'meubles' : 'meuble'}
      </p>

      {featured ? (
        <section aria-label="Résultats" className="flex flex-col gap-2 sm:gap-4">
          <div className="sm:hidden">
            <FeaturedCard product={featured.product} placement={featured.placement} />
          </div>
          <ul className="grid grid-cols-2 gap-2 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
            <li className="contents max-sm:hidden">
              <PromoCard />
            </li>
            {visible.map(({ product, placement }, index) => (
              <li key={product.id} className={index === 0 ? 'contents max-sm:hidden' : 'contents'}>
                <ProductCard product={product} placement={placement} index={index} />
              </li>
            ))}
            <li className="contents sm:hidden">
              <PromoCard />
            </li>
          </ul>
        </section>
      ) : (
        <div className="sf-card rounded-card px-6 py-14 text-center">
          <h2 className="text-xl font-semibold tracking-[-0.03em]">Aucun meuble ne rentre dans ces critères</h2>
          <p className="mx-auto mt-2 max-w-sm text-sm text-ink-soft">
            Agrandissez l’emplacement ou retirez un filtre. Vous pouvez aussi créer un meuble sur mesure dans le Studio.
          </p>
          <Button variant="secondary" className="mt-5" onClick={reset}>
            Tout réafficher
          </Button>
        </div>
      )}
    </div>
  );
}
