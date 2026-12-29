import type { DomainCheck, WorkshopDomainResponse } from '@spacefit/contracts';
import { Check, Clock, Globe } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { ApiRequestError } from '@/features/account/api';
import { showcaseAddress } from '@/lib/tenant';
import { checkDomain, fetchDomain, requestDomain } from '../api';
import { SHOWCASE_TEXT as T, showcaseError } from '../messages';

const FIELD = 'h-12.5 w-full min-w-0 rounded-2xl border border-white/90 bg-white/70 px-3.5 text-[0.9375rem]';
const LABEL = 'text-xs font-medium text-[var(--sf-soft)]';
const PILL = 'inline-flex h-7.5 items-center gap-1.5 rounded-full px-3 text-xs font-semibold';

function checkText(check: DomainCheck): string {
  return check.status === 'wrong' ? T.addressCheckResult.wrong(check.found ?? '') : T.addressCheckResult[check.status];
}

/**
 * Adresse de l'atelier (EF-42) : celle de sa vitrine, toujours en service, puis un domaine
 * propre s'il y a droit. Le domaine propre s'ajoute à la première adresse, il ne la remplace pas.
 */
export function AddressPanel({ orgId, owner }: { orgId: string; owner: boolean }) {
  const [domain, setDomain] = useState<WorkshopDomainResponse | null>(null);
  const [hostname, setHostname] = useState('');
  const [check, setCheck] = useState<DomainCheck | null>(null);
  const [busy, setBusy] = useState<'save' | 'check' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchDomain(orgId).then(
      (loaded) => {
        if (cancelled) return;
        setDomain(loaded);
        setHostname(loaded.domain?.hostname ?? '');
      },
      (cause: unknown) => !cancelled && setError(showcaseError(cause instanceof ApiRequestError ? cause.code : 'internal')),
    );
    return () => {
      cancelled = true;
    };
  }, [orgId]);

  if (!domain) return error ? <p role="alert" className="text-sm font-medium text-[var(--sf-signal)]">{error}</p> : null;

  const address = showcaseAddress(domain.slug, domain.baseDomain, window.location.origin + import.meta.env.BASE_URL);

  const save = async (next: string | null) => {
    setBusy('save');
    setError(null);
    setCheck(null);
    try {
      const saved = await requestDomain(orgId, next);
      setDomain(saved);
      setHostname(saved.domain?.hostname ?? '');
    } catch (cause) {
      setError(showcaseError(cause instanceof ApiRequestError ? cause.code : 'internal'));
    } finally {
      setBusy(null);
    }
  };

  const verify = async () => {
    setBusy('check');
    setError(null);
    try {
      setCheck(await checkDomain(orgId));
    } catch (cause) {
      setError(showcaseError(cause instanceof ApiRequestError ? cause.code : 'internal'));
    } finally {
      setBusy(null);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (hostname.trim() !== '') void save(hostname.trim());
  };

  return (
    <section className="sf-glass sf-rise flex flex-col gap-4 rounded-[2.125rem] p-6" style={{ animationDelay: '0.18s' }}>
      <h2 className="text-2xl font-semibold tracking-tight">{T.addressTitle}</h2>

      <div className="flex flex-col gap-1.5">
        <span className={LABEL}>{T.addressShowcase}</span>
        <div className="flex flex-wrap items-center gap-2.5">
          <code className="min-w-0 break-all rounded-2xl bg-white/70 px-3.5 py-3 font-mono text-[0.8125rem]">{address}</code>
          <span className={`${PILL} sf-glass-dark`}>
            <Check size={13} strokeWidth={2.2} aria-hidden />
            {T.addressLive}
          </span>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(address).then(
                () => setCopied(true),
                () => undefined,
              );
            }}
            className="inline-flex min-h-11 items-center px-1 text-sm font-medium underline underline-offset-4"
          >
            {T.addressCopy}
          </button>
        </div>
        <span role="status" className="min-h-4 text-xs text-[var(--sf-soft)]">
          {copied ? T.addressCopied : domain.baseDomain ? '' : T.addressSubdomainLater}
        </span>
      </div>

      <div className="flex flex-col gap-2.5">
        <span className={LABEL}>{T.addressCustom}</span>
        {!domain.allowed ? (
          <p className="text-sm leading-snug text-[var(--sf-soft)]">{T.addressCustomClosed}</p>
        ) : (
          <>
            <form onSubmit={submit} className="flex flex-wrap items-center gap-2.5">
              <input
                aria-label={T.addressCustom}
                value={hostname}
                disabled={!owner}
                placeholder={T.addressCustomPlaceholder}
                autoCapitalize="none"
                spellCheck={false}
                onChange={(event) => setHostname(event.target.value)}
                className={`${FIELD} max-w-80`}
              />
              {domain.domain && domain.domain.hostname === hostname.trim().toLowerCase() ? (
                <span className={`${PILL} ${domain.domain.status === 'active' ? 'sf-glass-dark' : 'bg-white/90'}`}>
                  {domain.domain.status === 'active' ? <Check size={13} strokeWidth={2.2} aria-hidden /> : <Clock size={13} strokeWidth={2.2} aria-hidden />}
                  {domain.domain.status === 'active' ? T.addressActive : T.addressPending}
                </span>
              ) : owner ? (
                <button type="submit" disabled={busy !== null || hostname.trim() === ''} className="sf-glass inline-flex min-h-11.5 items-center rounded-full px-4.5 text-sm font-medium disabled:opacity-60">
                  {T.addressRequest}
                </button>
              ) : null}
              {owner && domain.domain ? (
                <button type="button" disabled={busy !== null} onClick={() => void save(null)} className="inline-flex min-h-11 items-center px-1 text-sm font-medium underline underline-offset-4">
                  {T.addressRemove}
                </button>
              ) : null}
            </form>

            {domain.domain?.status === 'active' ? (
              <p role="status" className="text-sm leading-snug">
                {T.addressActiveNote(domain.domain.hostname)}
              </p>
            ) : domain.domain ? (
              <div className="sf-card flex flex-col gap-2 rounded-[1.25rem] px-4 py-3.5">
                <span className="text-sm leading-snug">{T.addressRecord}</span>
                {domain.cnameTarget ? (
                  <code className="self-start break-all rounded-[0.625rem] bg-white/80 px-3 py-2 font-mono text-[0.8125rem]">
                    CNAME&nbsp;&nbsp;{domain.domain.hostname}&nbsp;&nbsp;→&nbsp;&nbsp;{domain.cnameTarget}
                  </code>
                ) : (
                  <span className="text-[0.8125rem] text-[var(--sf-soft)]">{T.addressNoTarget}</span>
                )}
                <button type="button" disabled={busy !== null} onClick={() => void verify()} className="sf-glass inline-flex min-h-11.5 items-center gap-2 self-start rounded-full px-4.5 text-sm font-medium disabled:opacity-60">
                  <Globe size={17} aria-hidden />
                  {busy === 'check' ? T.addressChecking : T.addressCheck}
                </button>
                {check ? (
                  <p role="status" className="text-sm leading-snug">
                    {checkText(check)}
                  </p>
                ) : null}
              </div>
            ) : null}
          </>
        )}
      </div>
      <p role="alert" className="min-h-5 text-sm font-medium text-[var(--sf-signal)]">
        {error ?? ''}
      </p>
    </section>
  );
}
