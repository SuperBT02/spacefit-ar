import type { PublicShowcase, PublicShowcaseItem } from '@spacefit/contracts';
import { formatDimensions } from '@spacefit/core/units';
import { isSceneDocument } from '@spacefit/core/scene/validate';
import { Box, Check } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ApiRequestError } from '@/features/account/api';
import { AccountScreen } from '@/features/account/components/AccountScreen';
import { usePrefsStore } from '@/stores/prefsStore';
import { fetchPublicShowcase } from './api';
import { DocThumb } from './components/DocThumb';
import { PublicFrame } from './components/PublicFrame';
import { SHOWCASE_TEXT as T, showcaseError } from './messages';

type Load = { state: 'loading' } | { state: 'missing' } | { state: 'error'; message: string } | { state: 'ready'; showcase: PublicShowcase };

function ItemCard({ slug, item }: { slug: string; item: PublicShowcaseItem }) {
  const unit = usePrefsStore((state) => state.unit);
  const doc = isSceneDocument(item.document) ? item.document : null;
  return (
    <Link to={`/v/${slug}/${item.id}`} className="sf-card sf-rise flex min-w-0 flex-col gap-2.5 rounded-[1.625rem] p-2.5 lg:rounded-[1.875rem] lg:p-3">
      <span className="grid aspect-[4/3] place-items-center overflow-hidden rounded-[1.125rem] bg-white/70 lg:rounded-[1.375rem]">
        {doc ? <DocThumb cacheKey={`${item.id}:${item.publishedAt}`} doc={doc} alt={item.name} className="size-full object-contain" /> : null}
      </span>
      <span className="flex flex-col gap-0.5 px-1.5 pb-1.5 lg:px-2">
        <span className="text-[0.9375rem] font-semibold tracking-tight lg:text-lg">{item.name}</span>
        {item.description ? <span className="text-[0.8125rem] text-[var(--sf-muted)] max-lg:hidden">{item.description}</span> : null}
        {item.dimensions ? <span className="text-xs text-[var(--sf-soft)] lg:text-[0.8125rem]">{formatDimensions(item.dimensions, unit)}</span> : null}
      </span>
    </Link>
  );
}

/**
 * Vitrine publique d'un atelier : ses meubles publiés, en 3D, sans compte. Ni prix ni caméra.
 * `slug` vient de l'adresse de la page, ou du sous-domaine quand l'atelier est servi sous le sien.
 */
export function PublicShowcasePage({ slug: fixedSlug }: { slug?: string }) {
  const params = useParams();
  const slug = fixedSlug ?? params.slug ?? '';
  const [load, setLoad] = useState<Load>({ state: 'loading' });

  useEffect(() => {
    let cancelled = false;
    setLoad({ state: 'loading' });
    fetchPublicShowcase(slug).then(
      (showcase) => !cancelled && setLoad({ state: 'ready', showcase }),
      (cause: unknown) => {
        if (cancelled) return;
        const code = cause instanceof ApiRequestError ? cause.code : 'internal';
        setLoad(code === 'not_found' ? { state: 'missing' } : { state: 'error', message: showcaseError(code) });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [slug]);

  if (load.state !== 'ready') {
    return (
      <AccountScreen>
        {load.state === 'loading' ? (
          <p role="status" className="pt-6 text-sm text-[var(--sf-muted)]">
            {T.loading}
          </p>
        ) : (
          <>
            <h1 className="sf-title pt-6 text-[2.375rem]">
              <span>{T.notFoundTitle[0]}</span>
              <span>{T.notFoundTitle[1]}</span>
            </h1>
            <p role="alert" className="text-[0.9375rem] leading-normal text-[var(--sf-soft)]">
              {load.state === 'missing' ? T.notFoundDetail : load.message}
            </p>
          </>
        )}
      </AccountScreen>
    );
  }

  const { showcase } = load;
  return (
    <PublicFrame workshop={showcase.name} slug={showcase.slug} brand={showcase.brand}>
      <section className="flex flex-col gap-3 lg:max-w-160 lg:gap-4.5 lg:py-3">
        <h1 className="sf-title text-[2.125rem] lg:text-[3.625rem]">
          <span>{T.heroTitle[0]}</span>
          <span>
            {T.heroTitle[1]}
            <span aria-hidden className="sf-brand-star">
              *
            </span>
          </span>
        </h1>
        <p className="text-sm leading-normal text-[var(--sf-soft)] lg:text-[1.0625rem]">
          <span className="lg:hidden">{T.heroIntroShort}</span>
          <span className="max-lg:hidden">{T.heroIntro}</span>
        </p>
        <div className="flex flex-wrap gap-2">
          <span className="inline-flex h-7.5 items-center gap-1.5 rounded-full bg-white/90 px-3 text-xs font-semibold">
            <Box size={13} strokeWidth={2.2} aria-hidden />
            {T.publishedCount(showcase.items.length)}
          </span>
          <span className="inline-flex h-7.5 items-center gap-1.5 rounded-full bg-white/90 px-3 text-xs font-semibold">
            <Check size={13} strokeWidth={2.2} aria-hidden />
            {T.noAccount}
          </span>
        </div>
      </section>

      {showcase.items.length === 0 ? (
        <p className="text-[0.9375rem] text-[var(--sf-soft)]">{T.emptyShowcase}</p>
      ) : (
        <section aria-label={T.publishedCount(showcase.items.length)} className="grid grid-cols-2 gap-2.5 lg:grid-cols-[repeat(auto-fill,minmax(21rem,1fr))] lg:gap-4.5">
          {showcase.items.map((item) => (
            <ItemCard key={item.id} slug={showcase.slug} item={item} />
          ))}
        </section>
      )}

      <footer className="mt-auto pt-2 text-xs text-[var(--sf-muted)]">{T.madeWith}</footer>
    </PublicFrame>
  );
}
