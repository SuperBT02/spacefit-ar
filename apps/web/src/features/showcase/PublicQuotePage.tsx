import type { PublicQuote } from '@spacefit/contracts';
import { formatDimensions } from '@spacefit/core/units';
import { Check, Clock, ScanLine } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ApiRequestError } from '@/features/account/api';
import { AccountScreen } from '@/features/account/components/AccountScreen';
import { formatSpace, longDate, shortDate } from '@/features/projects/format';
import { usePrefsStore } from '@/stores/prefsStore';
import { fetchPublicQuote } from './api';
import { PublicFrame } from './components/PublicFrame';
import { describeMaterials } from './materials';
import { SHOWCASE_TEXT as T, showcaseError } from './messages';

type Load = { state: 'loading' } | { state: 'closed' } | { state: 'error'; message: string } | { state: 'ready'; quote: PublicQuote };

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-2.5 border-b border-black/[0.08] py-2.5 text-sm">
      <span className="text-[var(--sf-soft)]">{label}</span>
      <span className="text-right font-semibold">{value}</span>
    </div>
  );
}

/**
 * Le devis vu par le demandeur, ouvert par le jeton de son lien : sa demande, la réponse de
 * l'atelier, et l'accès à l'essai chez lui s'il a été invité. Le montant est celui que
 * l'artisan a écrit ; il est présenté comme indicatif jusqu'au relevé sur place (EF-06).
 */
export function PublicQuotePage() {
  const { token = '' } = useParams();
  const unit = usePrefsStore((state) => state.unit);
  const [load, setLoad] = useState<Load>({ state: 'loading' });

  useEffect(() => {
    let cancelled = false;
    fetchPublicQuote(token).then(
      (quote) => !cancelled && setLoad({ state: 'ready', quote }),
      (cause: unknown) => {
        if (cancelled) return;
        const code = cause instanceof ApiRequestError ? cause.code : 'internal';
        setLoad(code === 'not_found' ? { state: 'closed' } : { state: 'error', message: showcaseError(code) });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [token]);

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
              <span>{T.quoteClosedTitle[0]}</span>
              <span>{T.quoteClosedTitle[1]}</span>
            </h1>
            <p role="alert" className="text-[0.9375rem] leading-normal text-[var(--sf-soft)]">
              {load.state === 'closed' ? T.quoteClosedDetail : load.message}
            </p>
          </>
        )}
      </AccountScreen>
    );
  }

  const { quote } = load;
  const { reply } = quote;
  const materials = describeMaterials(quote.materialSelection);
  const space = formatSpace(quote.space, unit);
  return (
    <PublicFrame
      workshop={quote.workshop}
      slug={quote.slug}
      brand={quote.brand}
      aside={
        <span className={`inline-flex h-8.5 items-center gap-1.5 rounded-full px-3 text-xs font-semibold ${reply ? 'sf-glass-dark' : 'bg-white/90'}`}>
          {reply ? <Check size={13} strokeWidth={2.2} aria-hidden /> : <Clock size={13} strokeWidth={2.2} aria-hidden />}
          {reply ? T.quoteReceived : T.quoteWaiting}
        </span>
      }
    >
      <h1 className="sf-title text-[2.125rem] lg:text-[3.25rem]">
        <span>
          {T.yourQuote[0]} {T.yourQuote[1]}
          <span aria-hidden className="sf-brand-star">
            *
          </span>
        </span>
      </h1>
      <main className="sf-glass-strong sf-rise flex w-full max-w-160 flex-1 flex-col gap-3.5 rounded-[2.125rem] p-4 lg:flex-none lg:p-6">
        <div className="rounded-[1.25rem] bg-white/70 px-3.5 py-2.5">
          <span className="block text-[0.9375rem] font-semibold tracking-tight">{quote.itemName}</span>
          <span className="block text-xs text-[var(--sf-soft)]">{[formatDimensions(quote.itemDimensions, unit), materials].filter(Boolean).join(' · ')}</span>
        </div>

        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-[var(--sf-soft)]">
            {T.yourRequest} · {shortDate(quote.createdAt)}
          </span>
          {quote.message ? <p className="self-end rounded-[1.125rem] bg-white/45 px-3.5 py-2.5 text-sm leading-snug">{quote.message}</p> : null}
          {space ? <span className="text-xs text-[var(--sf-soft)]">{T.quoteSpace(space)}</span> : null}
        </div>

        {reply ? (
          <>
            <div className="flex max-w-[94%] flex-col gap-1 self-start rounded-[1.125rem] bg-white/70 px-3.5 py-2.5">
              <span className="text-xs text-[var(--sf-muted)]">
                {quote.workshop} · {shortDate(reply.repliedAt)}
              </span>
              <span className="whitespace-pre-line text-sm leading-snug">{reply.message}</span>
            </div>
            {reply.amount || reply.leadTime || reply.validUntil ? (
              <div className="flex flex-col">
                {reply.amount ? <Line label={T.amount} value={reply.amount} /> : null}
                {reply.leadTime ? <Line label={T.leadTime} value={reply.leadTime} /> : null}
                {reply.validUntil ? <Line label={T.validUntil} value={longDate(`${reply.validUntil}T12:00:00Z`)} /> : null}
              </div>
            ) : null}
            {reply.amount ? <p className="text-xs leading-snug text-[var(--sf-soft)]">{T.indicative}</p> : null}
          </>
        ) : (
          <p role="status" className="text-[0.9375rem] leading-normal text-[var(--sf-soft)]">
            {T.waitingDetail(quote.workshop)}
          </p>
        )}

        <div className="mt-auto flex flex-col gap-2 pt-2">
          {quote.projectId ? (
            <>
              <Link to={`/client/${quote.projectId}`} className="sf-brand-solid inline-flex min-h-14 items-center justify-center gap-2.5 rounded-full px-6 text-base font-medium">
                <ScanLine size={19} aria-hidden />
                {T.tryAtHome}
              </Link>
              <p className="text-center text-xs text-[var(--sf-muted)]">{T.tryAtHomeHint}</p>
            </>
          ) : null}
          <Link to={`/v/${quote.slug}`} className="sf-glass inline-flex min-h-13 items-center justify-center rounded-full px-4 text-[0.9375rem] font-medium">
            {T.seeShowcase}
          </Link>
        </div>
      </main>
    </PublicFrame>
  );
}
