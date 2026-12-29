import type { Brand, WorkshopBranding } from '@spacefit/contracts';
import { contrast, isHex, type Hex } from '@spacefit/core/brand';
import { AlertTriangle, ArrowRight, ChevronLeft, Upload } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate } from 'react-router';
import { ApiRequestError } from '@/features/account/api';
import { AccountScreen } from '@/features/account/components/AccountScreen';
import { WorkshopNav } from '@/features/account/components/WorkshopNav';
import { useSessionStore } from '@/features/account/sessionStore';
import { initials } from '@/features/projects/format';
import { fetchBranding, removeLogo, saveBranding, uploadLogo } from './api';
import { AddressPanel } from './components/AddressPanel';
import { brandStyle, DEFAULT_ACCENT, DEFAULT_PRIMARY, GROUND, logoUrl, resolveWorkshopBrand } from './brand';
import { SHOWCASE_TEXT as T, showcaseError } from './messages';

const LABEL = 'text-xs font-medium text-[var(--sf-soft)]';
const ratioText = (value: number): string => (Math.round(value * 10) / 10).toFixed(1).replace('.', ',');

interface ColorFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Contraste minimal attendu face au fond de la page. */
  minimum: number;
}

function ColorField({ id, label, value, onChange, minimum }: ColorFieldProps) {
  const valid = isHex(value);
  const ratio = valid ? contrast(value, GROUND) : null;
  return (
    <div className="flex min-w-0 flex-[1_1_12.5rem] flex-col gap-1.5">
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <div className="flex h-12.5 items-center gap-2.5 rounded-2xl border border-white/90 bg-white/70 px-2">
        <input
          type="color"
          aria-label={T.brandPick(label)}
          value={valid ? value.toLowerCase() : '#000000'}
          onChange={(event) => onChange(event.target.value)}
          className="size-8.5 shrink-0 cursor-pointer rounded-[0.6875rem] border border-black/15 bg-transparent p-0"
        />
        <input id={id} value={value} maxLength={7} spellCheck={false} autoCapitalize="none" aria-invalid={!valid} onChange={(event) => onChange(event.target.value.trim())} className="h-11 w-full min-w-0 bg-transparent text-[0.9375rem]" />
      </div>
      <span className="text-xs text-[var(--sf-soft)]">{ratio === null ? T.brandInvalid : ratio >= minimum ? T.brandReadable(ratioText(ratio)) : T.brandTooPale(ratioText(ratio))}</span>
    </div>
  );
}

function BrandForm({ orgId, branding, onSaved }: { orgId: string; branding: WorkshopBranding; onSaved: (brand: Brand) => void }) {
  const [primary, setPrimary] = useState(branding.primary ?? DEFAULT_PRIMARY);
  const [accent, setAccent] = useState(branding.accent ?? DEFAULT_ACCENT);
  const [brand, setBrand] = useState<Brand>(branding);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const valid = isHex(primary) && isHex(accent);
  const chosen = { primary: isHex(primary) ? primary : DEFAULT_PRIMARY, accent: isHex(accent) ? accent : DEFAULT_ACCENT } satisfies { primary: Hex; accent: Hex };
  const resolved = resolveWorkshopBrand(chosen);
  const logo = logoUrl(branding.slug, brand);

  const run = async (action: () => Promise<Brand>, done: string | null) => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const next = await action();
      setBrand(next);
      onSaved(next);
      setMessage(done);
    } catch (cause) {
      setError(showcaseError(cause instanceof ApiRequestError ? cause.code : 'internal'));
    } finally {
      setBusy(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid) return setError(T.brandInvalid);
    void run(() => saveBranding(orgId, chosen), T.brandSaved);
  };

  return (
    <div className="flex flex-wrap items-stretch gap-6">
      <form onSubmit={submit} className="sf-glass sf-rise flex min-w-0 flex-[999_1_32rem] flex-col gap-4 rounded-[2.125rem] p-6" noValidate>
        <h2 className="text-2xl font-semibold tracking-tight">{T.brandYours}</h2>
        <div className="flex flex-wrap items-center gap-4">
          {logo ? (
            <img src={logo} alt="" className="size-21 rounded-3xl bg-white object-contain" />
          ) : (
            <span aria-hidden className="grid size-21 place-items-center rounded-3xl text-2xl font-semibold" style={{ background: resolved.primary, color: resolved.onPrimary }}>
              {initials(branding.name)}
            </span>
          )}
          <div className="flex flex-col gap-1.5">
            <span className={LABEL}>{T.brandLogoHint}</span>
            <div className="flex flex-wrap gap-2">
              <input
                ref={file}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                tabIndex={-1}
                aria-hidden
                onChange={(event) => {
                  const picked = event.target.files?.[0];
                  event.target.value = '';
                  if (picked) void run(() => uploadLogo(orgId, picked), null);
                }}
              />
              <button type="button" disabled={busy} onClick={() => file.current?.click()} className="sf-glass inline-flex min-h-11.5 items-center gap-2 rounded-full px-4.5 text-sm font-medium disabled:opacity-60">
                <Upload size={17} aria-hidden />
                {logo ? T.brandChangeLogo : T.brandAddLogo}
              </button>
              {logo ? (
                <button type="button" disabled={busy} onClick={() => void run(() => removeLogo(orgId), null)} className="inline-flex min-h-11.5 items-center px-2 text-sm font-medium underline underline-offset-4">
                  {T.brandRemoveLogo}
                </button>
              ) : null}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-3.5">
          <ColorField id="brand-primary" label={T.brandPrimary} value={primary} onChange={setPrimary} minimum={3} />
          <ColorField id="brand-accent" label={T.brandAccent} value={accent} onChange={setAccent} minimum={4.5} />
        </div>

        {/* Une teinte trop peu contrastée est corrigée, jamais refusée, et la correction est dite (EF-41). */}
        {valid
          ? resolved.notices.map((notice) => (
              <div key={notice.field} role="status" className="sf-card flex items-start gap-3 rounded-[1.25rem] px-4 py-3.5">
                <AlertTriangle size={20} aria-hidden className="shrink-0" />
                <div className="flex flex-col gap-2">
                  <span className="text-sm leading-snug">{notice.field === 'accent' ? T.brandNoticeAccent : T.brandNoticePrimary}</span>
                  <div className="flex flex-wrap items-center gap-2.5 text-[0.8125rem] font-medium">
                    <span className="inline-flex items-center gap-1.5">
                      <span aria-hidden className="size-5 rounded-[0.4375rem] border border-black/15" style={{ background: notice.chosen }} />
                      {notice.chosen.toUpperCase()}
                    </span>
                    <ArrowRight size={16} aria-hidden />
                    <span className="inline-flex items-center gap-1.5">
                      <span aria-hidden className="size-5 rounded-[0.4375rem]" style={{ background: notice.used }} />
                      {T.brandUsed(notice.used.toUpperCase(), ratioText(notice.usedRatio))}
                    </span>
                  </div>
                </div>
              </div>
            ))
          : null}

        <p role="alert" className="min-h-5 text-sm font-medium text-[var(--sf-signal)]">
          {error ?? ''}
        </p>
        {message ? <p role="status" className="text-sm text-[var(--sf-soft)]">{message}</p> : null}
        <div className="mt-auto flex flex-wrap items-center gap-3">
          <button type="submit" disabled={busy || !valid} aria-busy={busy} className="sf-glass-dark inline-flex min-h-14 items-center justify-center rounded-full px-8 text-base font-medium disabled:opacity-60">
            {busy ? T.brandSaving : T.brandSave}
          </button>
          {branding.primary || branding.accent || brand.primary || brand.accent ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setPrimary(DEFAULT_PRIMARY);
                setAccent(DEFAULT_ACCENT);
                void run(() => saveBranding(orgId, { primary: null, accent: null }), T.brandSaved);
              }}
              className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4"
            >
              {T.brandReset}
            </button>
          ) : null}
        </div>
      </form>

      <aside aria-label={T.brandPreview} className="sf-glass sf-rise flex w-full min-w-0 flex-[1_1_22.5rem] flex-col gap-3.5 rounded-[2.125rem] p-5 lg:max-w-105" style={{ animationDelay: '0.12s' }}>
        <span className="text-[0.8125rem] font-semibold">{T.brandPreview}</span>
        <div className="flex flex-col gap-3 rounded-[1.625rem] border border-white/90 p-3.5" style={{ background: GROUND, ...brandStyle(chosen) }}>
          <span className="sf-glass-strong inline-flex h-11.5 items-center gap-2 self-start rounded-full pr-4 pl-1.5 text-[0.8125rem] font-semibold">
            {logo ? (
              <img src={logo} alt="" className="size-8.5 rounded-full bg-white object-contain" />
            ) : (
              <span aria-hidden className="sf-brand-solid grid size-8.5 place-items-center rounded-full text-[0.6875rem]">
                {initials(branding.name)}
              </span>
            )}
            {branding.name}
          </span>
          <span className="text-[1.625rem] leading-[1.04] font-medium tracking-tighter">
            {T.heroTitle[0]} {T.heroTitle[1]}
            <span aria-hidden className="sf-brand-star">
              *
            </span>
          </span>
          <span className="inline-flex h-6.5 items-center self-start rounded-full px-2.5 text-xs font-semibold" style={{ background: resolved.accent, color: resolved.onAccent }}>
            {T.brandPreviewTag}
          </span>
          <span className="sf-brand-solid inline-flex min-h-12.5 items-center justify-center rounded-full text-[0.9375rem] font-medium">{T.askQuote}</span>
        </div>
        <p className="text-xs leading-snug text-[var(--sf-soft)]">{T.brandNote}</p>
      </aside>
    </div>
  );
}

/** Marque de l'atelier (EF-41) : un logo et deux couleurs, avec l'aperçu de la vitrine. */
export function BrandingPage() {
  const sessionStatus = useSessionStore((state) => state.status);
  const organization = useSessionStore((state) => state.organizations[0]);
  const [branding, setBranding] = useState<WorkshopBranding | null>(null);
  const [error, setError] = useState<string | null>(null);
  const orgId = organization?.id;

  useEffect(() => {
    if (!orgId) return;
    let cancelled = false;
    fetchBranding(orgId).then(
      (loaded) => !cancelled && setBranding(loaded),
      (cause: unknown) => !cancelled && setError(showcaseError(cause instanceof ApiRequestError ? cause.code : 'internal')),
    );
    return () => {
      cancelled = true;
    };
  }, [orgId]);

  if (sessionStatus === 'signed-out') return <Navigate to="/connexion" replace />;

  return (
    <AccountScreen layout="page" className="pb-28 lg:gap-7 lg:pb-12">
      <WorkshopNav current="showcase" />
      <div className="flex flex-wrap items-end justify-between gap-4 lg:pt-3">
        <div className="flex flex-col gap-2">
          <Link to="/vitrine" className="inline-flex min-h-11 items-center gap-2 self-start text-sm font-medium">
            <ChevronLeft size={18} aria-hidden />
            {T.brandBack}
          </Link>
          <h1 className="sf-title text-[2.5rem] lg:text-[3.5rem]">
            <span>
              {T.brandTitle}
              <span aria-hidden className="sf-star">
                *
              </span>
            </span>
          </h1>
        </div>
        <span className="text-sm text-[var(--sf-soft)]">{T.brandOwnerOnly}</span>
      </div>
      {error ? <p role="alert" className="text-sm font-medium text-[var(--sf-signal)]">{error}</p> : null}
      {branding && orgId ? (
        organization.role === 'owner' ? (
          <BrandForm orgId={orgId} branding={branding} onSaved={() => undefined} />
        ) : (
          <p className="sf-glass rounded-[2.125rem] p-5.5 text-sm text-[var(--sf-soft)]">{T.brandOwnerOnly}.</p>
        )
      ) : null}
      {orgId ? <AddressPanel orgId={orgId} owner={organization?.role === 'owner'} /> : null}
    </AccountScreen>
  );
}
