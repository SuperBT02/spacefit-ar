import type { Quote, ReplyQuoteResponse } from '@spacefit/contracts';
import { formatDimensions } from '@spacefit/core/units';
import { AlertTriangle, Mail, Ruler } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate } from 'react-router';
import { ApiRequestError } from '@/features/account/api';
import { AccountScreen } from '@/features/account/components/AccountScreen';
import { WorkshopNav } from '@/features/account/components/WorkshopNav';
import { useSessionStore } from '@/features/account/sessionStore';
import { CreationCover } from '@/features/projects/components/CreationCover';
import { dateTime, formatSpace, longDate } from '@/features/projects/format';
import { cn } from '@/lib/cn';
import { usePrefsStore } from '@/stores/prefsStore';
import { archiveQuote, fetchQuotes, replyToQuote } from './api';
import { describeMaterials } from './materials';
import { QUOTE_STATUS, SHOWCASE_TEXT as T, showcaseError } from './messages';

const FIELD = 'h-12.5 w-full min-w-0 rounded-2xl border border-white/90 bg-white/70 px-3.5 text-[0.9375rem]';
const LABEL = 'text-xs font-medium text-[var(--sf-soft)]';
const PILL = 'inline-flex min-h-7.5 items-center gap-1.5 rounded-full bg-white/90 px-3 py-1 text-xs font-semibold';

interface ReplyFormProps {
  orgId: string;
  quote: Quote;
  onDone: (result: ReplyQuoteResponse | null) => void;
}

function ReplyForm({ orgId, quote, onDone }: ReplyFormProps) {
  const [message, setMessage] = useState(quote.reply?.message ?? '');
  const [amount, setAmount] = useState(quote.reply?.amount ?? '');
  const [leadTime, setLeadTime] = useState(quote.reply?.leadTime ?? '');
  const [validUntil, setValidUntil] = useState(quote.reply?.validUntil ?? '');
  const [invite, setInvite] = useState(quote.projectId === null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<ReplyQuoteResponse | null>) => {
    setBusy(true);
    setError(null);
    try {
      onDone(await action());
    } catch (cause) {
      setError(showcaseError(cause instanceof ApiRequestError ? cause.code : 'internal'));
    } finally {
      setBusy(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (message.trim() === '') return setError(showcaseError('invalid_request'));
    void run(() => replyToQuote(orgId, quote.id, { message, amount, leadTime, validUntil: validUntil === '' ? null : validUntil, invite: invite && quote.projectId === null }));
  };

  return (
    <form aria-label={T.replyTitle} onSubmit={submit} className="sf-card flex flex-col gap-3 rounded-[1.375rem] px-4.5 py-4">
      <span className="text-[0.9375rem] font-semibold">{T.replyTitle}</span>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="rep-message" className={LABEL}>{T.replyMessage}</label>
        <textarea id="rep-message" rows={3} maxLength={1500} value={message} onChange={(event) => setMessage(event.target.value)} className={`${FIELD} h-auto resize-none py-3 leading-snug`} />
      </div>
      <div className="flex flex-wrap gap-2.5">
        <div className="flex min-w-0 flex-[1_1_11rem] flex-col gap-1.5">
          <label htmlFor="rep-amount" className={LABEL}>{T.replyAmount}</label>
          <input id="rep-amount" value={amount} maxLength={40} placeholder={T.replyAmountHint} onChange={(event) => setAmount(event.target.value)} className={FIELD} />
        </div>
        <div className="flex min-w-0 flex-[1_1_10rem] flex-col gap-1.5">
          <label htmlFor="rep-lead" className={LABEL}>{T.replyLeadTime}</label>
          <input id="rep-lead" value={leadTime} maxLength={60} onChange={(event) => setLeadTime(event.target.value)} className={FIELD} />
        </div>
        <div className="flex min-w-0 flex-[1_1_11rem] flex-col gap-1.5">
          <label htmlFor="rep-valid" className={LABEL}>{T.replyValidUntil}</label>
          <input id="rep-valid" type="date" value={validUntil} onChange={(event) => setValidUntil(event.target.value)} className={FIELD} />
        </div>
      </div>
      {quote.projectId === null ? (
        <label htmlFor="rep-invite" className="flex min-h-11 items-center gap-2.5 text-sm leading-snug">
          <input id="rep-invite" type="checkbox" checked={invite} onChange={(event) => setInvite(event.target.checked)} className="size-5 shrink-0 accent-[var(--sf-ink)]" />
          {T.replyInvite}
        </label>
      ) : (
        <p className="text-sm text-[var(--sf-soft)]">
          {T.replyAlreadyInvited}{' '}
          <Link to={`/projets/${quote.projectId}`} className="font-medium underline underline-offset-4">
            {T.openProject}
          </Link>
        </p>
      )}
      <p role="alert" className="min-h-5 text-sm font-medium text-[var(--sf-signal)]">
        {error ?? ''}
      </p>
      <div className="flex flex-wrap gap-2.5">
        <button type="submit" disabled={busy} aria-busy={busy} className="sf-glass-dark inline-flex min-h-14 items-center justify-center gap-2.5 rounded-full px-6 text-base font-medium disabled:opacity-60">
          <Mail size={19} aria-hidden />
          {busy ? T.sendingReply : T.sendReply}
        </button>
        {quote.status === 'new' ? (
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await archiveQuote(orgId, quote.id);
                return null;
              })
            }
            className="sf-glass inline-flex min-h-14 items-center justify-center rounded-full px-6 text-[0.9375rem] font-medium disabled:opacity-60"
          >
            {T.archive}
          </button>
        ) : null}
      </div>
    </form>
  );
}

/** Demandes de devis reçues depuis la vitrine, et la réponse de l'atelier. */
export function QuotesPage() {
  const sessionStatus = useSessionStore((state) => state.status);
  const orgId = useSessionStore((state) => state.organizations[0]?.id);
  const unit = usePrefsStore((state) => state.unit);
  const [quotes, setQuotes] = useState<Quote[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<ReplyQuoteResponse | null>(null);

  const reload = useCallback(async () => {
    if (!orgId) return;
    try {
      setQuotes(await fetchQuotes(orgId));
    } catch (cause) {
      setError(showcaseError(cause instanceof ApiRequestError ? cause.code : 'internal'));
    }
  }, [orgId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  if (sessionStatus === 'signed-out') return <Navigate to="/connexion" replace />;

  const selected = quotes?.find((quote) => quote.id === selectedId) ?? quotes?.[0] ?? null;
  const fresh = (quotes ?? []).filter((quote) => quote.status === 'new').length;
  const space = selected ? formatSpace(selected.space, unit) : null;
  const materials = selected ? describeMaterials(selected.materialSelection) : '';

  return (
    <AccountScreen layout="page" className="pb-28 lg:gap-7 lg:pb-12">
      <WorkshopNav current="quotes" />
      <div className="flex flex-wrap items-end justify-between gap-4 lg:pt-3">
        <h1 className="sf-title text-[2.5rem] lg:text-[3.5rem]">
          <span>
            {T.quotesTitle}
            <span aria-hidden className="sf-star">
              *
            </span>
          </span>
        </h1>
        <span className="text-sm text-[var(--sf-soft)]">{T.quotesCaption(fresh)}</span>
      </div>

      {error ? <p role="alert" className="text-sm font-medium text-[var(--sf-signal)]">{error}</p> : null}
      {quotes && quotes.length === 0 ? <p className="sf-glass rounded-[2.125rem] p-5.5 text-sm leading-snug text-[var(--sf-soft)]">{T.quotesEmpty}</p> : null}

      {selected && orgId ? (
        <div className="flex flex-wrap items-start gap-6">
          <section aria-label={T.quotesTitle} className="sf-glass sf-rise flex w-full min-w-0 flex-[1_1_23.75rem] flex-col gap-2 rounded-[2.125rem] p-3.5 lg:max-w-115">
            {(quotes ?? []).map((quote) => (
              <button
                key={quote.id}
                type="button"
                aria-pressed={quote.id === selected.id}
                onClick={() => {
                  setSelectedId(quote.id);
                  setOutcome(null);
                }}
                className={cn('flex min-h-16 items-center gap-3 rounded-[1.25rem] px-3.5 py-2 text-left', quote.id === selected.id ? 'bg-white/80 outline-2 -outline-offset-2 outline-[var(--sf-ink)]' : 'bg-white/45')}
              >
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate text-[0.9375rem] font-semibold tracking-tight">{quote.name}</span>
                  <span className="truncate text-[0.8125rem] text-[var(--sf-soft)]">{quote.itemName}</span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  <span className="text-xs text-[var(--sf-muted)]">{dateTime(quote.createdAt)}</span>
                  <span className={cn('inline-flex h-5.5 items-center rounded-full px-2.5 text-xs font-semibold', quote.status === 'new' ? 'sf-glass-dark' : 'bg-white/80')}>{QUOTE_STATUS[quote.status]}</span>
                </span>
              </button>
            ))}
          </section>

          <main className="sf-glass sf-rise flex min-w-0 flex-[999_1_32rem] flex-col gap-4 rounded-[2.125rem] p-5 lg:p-6.5" style={{ animationDelay: '0.1s' }}>
            <div className="flex flex-wrap items-center gap-4">
              <span className="grid h-29.5 w-37.5 shrink-0 place-items-center overflow-hidden rounded-[1.375rem] bg-white/70">
                <CreationCover creationId={selected.creationId} className="size-full object-contain" />
              </span>
              <div className="flex min-w-0 flex-col gap-1">
                <h2 className="text-[1.75rem] font-semibold tracking-tight">{selected.name}</h2>
                <span className="text-sm text-[var(--sf-soft)]">{selected.email}</span>
                <span className="text-sm text-[var(--sf-soft)]">{[selected.itemName, formatDimensions(selected.itemDimensions, unit), materials].filter(Boolean).join(' · ')}</span>
              </div>
            </div>
            {selected.message ? <p className="max-w-155 self-start whitespace-pre-line rounded-[1.125rem] bg-white/70 px-4 py-3 text-[0.9375rem] leading-snug">{selected.message}</p> : null}
            {space ? (
              <div className="flex flex-wrap gap-2">
                <span className={PILL}>
                  <Ruler size={13} strokeWidth={2.2} aria-hidden />
                  {T.quoteSpace(space)}
                </span>
                <span className={PILL}>
                  <AlertTriangle size={13} strokeWidth={2.2} aria-hidden />
                  {T.quoteSpaceWarning}
                </span>
              </div>
            ) : null}

            {selected.reply ? <p className="text-sm font-medium">{T.replied(longDate(selected.reply.repliedAt))}</p> : null}
            {outcome && outcome.quote.id === selected.id ? (
              <div role="status" className="flex flex-col gap-1.5 rounded-[1.125rem] bg-white/70 px-4 py-3 text-sm leading-snug">
                <span>{T.replyMail[outcome.mail]}</span>
                {outcome.link ? <code className="break-all rounded-lg bg-white/80 px-2 py-1.5 font-mono text-xs">{outcome.link}</code> : null}
                {T.replyInvitation[outcome.invitation] ? <span>{T.replyInvitation[outcome.invitation]}</span> : null}
              </div>
            ) : null}

            <ReplyForm
              key={`${selected.id}:${selected.reply?.repliedAt ?? ''}:${selected.projectId ?? ''}`}
              orgId={orgId}
              quote={selected}
              onDone={(result) => {
                setOutcome(result);
                void reload();
              }}
            />
          </main>
        </div>
      ) : null}
    </AccountScreen>
  );
}
