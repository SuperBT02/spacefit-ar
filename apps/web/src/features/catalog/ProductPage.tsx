import { ArrowLeft, Check, PencilRuler, PersonStanding, RotateCw, Ruler, ScanLine, Scan, SlidersHorizontal, Truck } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { envelopeVolume, formatValue, type DisplayUnit } from '@spacefit/core/units';
import { findModelForProduct } from '@/features/configurator/models';
import { FitVerdictCard } from '@/features/fit/FitVerdictCard';
import { cn } from '@/lib/cn';
import { formatPrice } from '@/lib/format';
import { useMediaQuery } from '@/lib/useMediaQuery';
import { usePrefsStore } from '@/stores/prefsStore';
import { useAllowed } from '@/stores/accessStore';
import { ButtonLink, IconButton } from '@/ui';
import { FinishSwatch } from './components/FinishSwatch';
import { PhoneHandoff } from './components/PhoneHandoff';
import { ProductViewer } from './components/ProductViewer';
import { CATEGORY_LABELS, MANUFACTURERS } from './data/manufacturers';
import { findFinish, findProduct } from './data/products';
import type { Product } from './data/types';

const numberFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });

export function ProductPage() {
  const { productId } = useParams();
  const product = findProduct(productId);
  if (!product) return <ProductNotFound />;
  // `key` : changer de produit réinitialise l'état local de la fiche (cotes, rotation).
  return <ProductSheet key={product.id} product={product} />;
}

function ProductSheet({ product }: { product: Product }) {
  const [params, setParams] = useSearchParams();
  const finish = findFinish(product, params.get('finition'));
  const unit = usePrefsStore((state) => state.unit);
  const setUnit = usePrefsStore((state) => state.setUnit);
  const [showDimensions, setShowDimensions] = useState(true);
  const [autoRotate, setAutoRotate] = useState(false);
  const [context, setContext] = useState(false);
  const [resetSignal, setResetSignal] = useState(0);
  // Souris + grand écran = ordinateur : on y propose de basculer l'essai sur le téléphone.
  const desktop = useMediaQuery('(pointer: fine) and (min-width: 1024px)');

  const doc = useMemo(() => product.build(finish.materials), [product, finish]);
  const manufacturer = MANUFACTURERS[product.manufacturerId];
  const arLink = `/ar?produit=${product.id}&finition=${finish.id}`;
  const adjustable = findModelForProduct(product.id);
  // Cible saas : l'essai avec la caméra est pour les clients invités, les outils pour les ateliers.
  const canTry = useAllowed('guest');
  const canMake = useAllowed('member');

  return (
    <div className="mx-auto w-full max-w-7xl px-4 pt-4 pb-10 sm:px-6 lg:px-8 lg:pt-8">
      <Link
        to="/"
        className="mb-4 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-ink-soft hover:text-ink"
      >
        <ArrowLeft size={16} aria-hidden />
        Catalogue
        <span className="text-muted">/ {CATEGORY_LABELS[product.category]}</span>
      </Link>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] lg:gap-10">
        {/* ── Visionneuse 3D ─────────────────────────────────────────────── */}
        <div className="lg:sticky lg:top-24 lg:self-start">
          <div className="relative h-[52dvh] min-h-80 overflow-hidden rounded-card border border-line bg-linear-to-b from-surface to-sunken lg:h-[calc(100dvh-9rem)] lg:max-h-[46rem]">
            <ProductViewer
              doc={doc}
              showDimensions={showDimensions}
              autoRotate={autoRotate}
              unit={unit}
              resetSignal={resetSignal}
              context={context}
            />

            <div className="absolute top-3 right-3 flex flex-col gap-2">
              <IconButton
                label={showDimensions ? 'Masquer les cotes' : 'Afficher les cotes'}
                active={showDimensions}
                onClick={() => setShowDimensions((value) => !value)}
              >
                <Ruler size={18} aria-hidden />
              </IconButton>
              <IconButton
                label={context ? 'Retirer la silhouette et le décor' : 'Voir l’échelle : silhouette de 1,75 m et décor'}
                active={context}
                onClick={() => setContext((value) => !value)}
              >
                <PersonStanding size={19} aria-hidden />
              </IconButton>
              <IconButton
                label={autoRotate ? 'Arrêter la rotation' : 'Rotation automatique'}
                active={autoRotate}
                onClick={() => setAutoRotate((value) => !value)}
              >
                <RotateCw size={18} aria-hidden />
              </IconButton>
              <IconButton label="Recentrer la vue" onClick={() => setResetSignal((value) => value + 1)}>
                <Scan size={18} aria-hidden />
              </IconButton>
            </div>

            <p className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-surface/85 px-3 py-1.5 text-xs font-medium whitespace-nowrap text-ink-soft backdrop-blur">
              Glissez pour tourner · pincez ou molette pour zoomer
            </p>
          </div>
        </div>

        {/* ── Fiche ──────────────────────────────────────────────────────── */}
        <div className="flex flex-col gap-7">
          <header>
            <p className="text-sm font-semibold text-brand">
              {manufacturer.name} <span className="font-normal text-muted">· {product.kind}</span>
            </p>
            <h1 className="mt-1 text-4xl font-semibold tracking-tight">{product.name}</h1>
            <p className="mt-2 text-lg text-ink-soft text-pretty">{product.tagline}</p>
            <p className="mt-4 text-2xl font-semibold">
              {formatPrice(product.priceEUR)}
              <span className="ml-2 text-sm font-normal text-muted">prix public conseillé</span>
            </p>
          </header>

          <DimensionsCard product={product} unit={unit} onUnitChange={setUnit} />

          <FitVerdictCard size={product.dimensions} name={product.name} />

          <section aria-labelledby="finishes-title">
            <h2 id="finishes-title" className="mb-3 flex items-baseline justify-between text-sm font-semibold">
              Finition
              <span className="font-normal text-ink-soft">{finish.label}</span>
            </h2>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-labelledby="finishes-title">
              {product.finishes.map((option) => {
                const selected = option.id === finish.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setParams({ finition: option.id }, { replace: true })}
                    className={cn(
                      'flex min-h-13 items-center gap-3 rounded-2xl border px-3.5 text-left text-sm font-medium transition-colors',
                      selected
                        ? 'border-brand bg-brand-soft text-ink ring-1 ring-brand'
                        : 'border-line bg-surface text-ink-soft hover:border-line-strong',
                    )}
                  >
                    <FinishSwatch finish={option} size={26} />
                    <span className="flex-1 leading-tight">{option.label}</span>
                    {selected && <Check size={16} className="text-brand" aria-hidden />}
                  </button>
                );
              })}
            </div>
          </section>

          <div className="flex flex-col gap-2.5">
            {canTry && (
              <ButtonLink to={arLink} size="lg" block>
                <ScanLine size={20} aria-hidden />
                Tester dans ma pièce (AR)
              </ButtonLink>
            )}
            {canMake && (
              <ButtonLink to={`/studio?base=${product.id}`} variant="secondary" size="lg" block>
                <PencilRuler size={18} aria-hidden />
                Personnaliser dans le Studio
              </ButtonLink>
            )}
            {canMake && adjustable && (
              <ButtonLink to={`/sur-mesure/${adjustable.id}?finition=${finish.id}`} variant="secondary" size="lg" block>
                <SlidersHorizontal size={18} aria-hidden />
                Régler ce modèle à mes mesures
              </ButtonLink>
            )}
            <p className="flex items-center justify-center gap-2 pt-1 text-xs text-muted">
              <Truck size={14} aria-hidden />
              Fabrication à la commande · livraison sous {product.leadTimeWeeks} semaines
            </p>
          </div>

          {desktop && canTry && <PhoneHandoff arPath={arLink} productName={product.name} />}

          <section className="border-t border-line pt-6">
            <h2 className="mb-2 text-sm font-semibold">Description</h2>
            <p className="text-[0.95rem] leading-relaxed text-ink-soft text-pretty">{product.description}</p>
            <ul className="mt-4 flex flex-col gap-2">
              {product.highlights.map((highlight) => (
                <li key={highlight} className="flex items-center gap-2.5 text-sm">
                  <span className="grid size-5 place-items-center rounded-full bg-brand-soft text-brand">
                    <Check size={12} strokeWidth={3} aria-hidden />
                  </span>
                  {highlight}
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-card bg-sunken/70 p-5 text-sm">
            <p className="font-semibold">{manufacturer.name}</p>
            <p className="text-ink-soft">
              {manufacturer.origin} — {manufacturer.tagline}
            </p>
            <p className="mt-3 text-xs text-muted">Réf. fabricant {product.reference}</p>
          </section>
        </div>
      </div>
    </div>
  );
}

interface DimensionsCardProps {
  product: Product;
  unit: DisplayUnit;
  onUnitChange: (unit: DisplayUnit) => void;
}

function DimensionsCard({ product, unit, onUnitChange }: DimensionsCardProps) {
  const { width, depth, height } = product.dimensions;
  const rows = [
    { label: 'Largeur', axis: 'L', value: width },
    { label: 'Profondeur', axis: 'P', value: depth },
    { label: 'Hauteur', axis: 'H', value: height },
  ];

  return (
    <section aria-labelledby="dimensions-title" className="rounded-card border border-line bg-surface p-5">
      <div className="mb-4 flex items-center justify-between">
        <h2 id="dimensions-title" className="text-sm font-semibold">
          Cotes réelles
        </h2>
        <div className="flex rounded-full bg-sunken p-0.5" role="group" aria-label="Unité d’affichage">
          {(['cm', 'mm'] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={unit === option}
              onClick={() => onUnitChange(option)}
              className={cn(
                'min-h-8 rounded-full px-3.5 text-xs font-semibold transition-colors',
                unit === option ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink',
              )}
            >
              {option}
            </button>
          ))}
        </div>
      </div>

      <dl className="grid grid-cols-3 gap-2">
        {rows.map((row) => (
          <div key={row.axis} className="rounded-2xl bg-sunken/70 px-3 py-3">
            <dt className="text-xs text-muted">{row.label}</dt>
            <dd className="mt-0.5 text-xl font-semibold tracking-tight">
              {formatValue(row.value, unit)}
              <span className="ml-1 text-xs font-semibold text-muted">{unit}</span>
            </dd>
          </div>
        ))}
      </dl>

      <p className="mt-3 text-xs text-muted">
        Encombrement {numberFormat.format(envelopeVolume(product.dimensions))} m³ · emprise au sol{' '}
        {numberFormat.format(width * depth)} m² · modèle 3D à l’échelle 1:1
      </p>
    </section>
  );
}

function ProductNotFound() {
  return (
    <div className="mx-auto max-w-md px-6 py-24 text-center">
      <h1 className="text-2xl font-semibold tracking-tight">Ce meuble n’est plus au catalogue</h1>
      <p className="mt-2 text-ink-soft">Le lien est peut-être incomplet, ou la référence a été retirée.</p>
      <ButtonLink to="/" className="mt-6">
        Retour au catalogue
      </ButtonLink>
    </div>
  );
}
