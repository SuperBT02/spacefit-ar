import type { MaterialSelection, PublicShowcaseItemResponse } from '@spacefit/contracts';
import { closeUpFrame } from '@spacefit/core/geometry';
import type { MaterialId } from '@spacefit/core/scene';
import { isSceneDocument } from '@spacefit/core/scene/validate';
import { formatDimensions } from '@spacefit/core/units';
import { Box, Check, Lock, Mail, Ruler } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { ApiRequestError } from '@/features/account/api';
import { AccountScreen } from '@/features/account/components/AccountScreen';
import { announceShowcaseItem } from '@/features/assets/assetSource';
import { ProductViewer } from '@/features/catalog/components/ProductViewer';
import { VerdictPill } from '@/features/projects/components/VerdictPill';
import { formatSpace, fromField } from '@/features/projects/format';
import { projectVerdict } from '@/features/projects/verdict';
import { usePrefsStore } from '@/stores/prefsStore';
import { fetchPublicItem, requestQuote } from './api';
import { MaterialPicker } from './components/MaterialPicker';
import { PublicFrame } from './components/PublicFrame';
import { describeMaterials, withSelection } from './materials';
import { SHOWCASE_TEXT as T, showcaseError } from './messages';

type Load = { state: 'loading' } | { state: 'missing' } | { state: 'error'; message: string } | { state: 'ready'; data: PublicShowcaseItemResponse };
type Step = 'view' | 'quote' | 'sent';

const FIELD = 'h-12.5 w-full min-w-0 rounded-2xl border border-white/90 bg-white/70 px-3.5 text-[0.9375rem]';
const LABEL = 'text-xs font-medium text-[var(--sf-soft)]';
const PRIMARY = 'sf-brand-solid inline-flex min-h-14 items-center justify-center gap-2.5 rounded-full px-6 text-base font-medium disabled:opacity-60';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Un meuble publié, pour un visiteur sans compte : vue 3D, matières proposées par l'artisan,
 * verdict « Ça rentre » sur des cotes saisies, puis demande de devis. L'essai à taille réelle
 * est montré verrouillé : il s'ouvre par une invitation de l'atelier.
 */
export function PublicItemPage() {
  const { slug = '', itemId = '' } = useParams();
  const unit = usePrefsStore((state) => state.unit);
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [selection, setSelection] = useState<MaterialSelection>({});
  const [zoom, setZoom] = useState<{ part: string; key: number } | null>(null);
  const [space, setSpace] = useState({ width: '', depth: '', height: '' });
  const [step, setStep] = useState<Step>('view');
  const [form, setForm] = useState({ name: '', email: '', message: '', website: '', joinSpace: true });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Un meuble importé se lit par l'accès public de CE meuble publié.
  useEffect(() => {
    announceShowcaseItem({ slug, itemId });
    return () => announceShowcaseItem(null);
  }, [slug, itemId]);

  useEffect(() => {
    let cancelled = false;
    setLoad({ state: 'loading' });
    fetchPublicItem(slug, itemId).then(
      (data) => !cancelled && setLoad({ state: 'ready', data }),
      (cause: unknown) => {
        if (cancelled) return;
        const code = cause instanceof ApiRequestError ? cause.code : 'internal';
        setLoad(code === 'not_found' ? { state: 'missing' } : { state: 'error', message: showcaseError(code) });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [slug, itemId]);

  const item = load.state === 'ready' ? load.data.item : null;
  const doc = useMemo(() => {
    if (!item || !isSceneDocument(item.document)) return null;
    return withSelection(item.document, item.materialOptions, selection);
  }, [item, selection]);
  const closeUp = useMemo(() => {
    if (!doc || !zoom) return null;
    const frame = closeUpFrame(doc, zoom.part as MaterialId);
    return frame ? { ...frame, key: zoom.key } : null;
  }, [doc, zoom]);

  if (load.state !== 'ready' || !item || !doc) {
    return (
      <AccountScreen>
        {load.state === 'loading' ? (
          <p role="status" className="pt-6 text-sm text-[var(--sf-muted)]">
            {T.loading}
          </p>
        ) : (
          <>
            <p role="alert" className="pt-6 text-[0.9375rem] leading-normal text-[var(--sf-soft)]">
              {load.state === 'error' ? load.message : T.itemNotFound}
            </p>
            <Link to={`/v/${slug}`} className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4">
              {T.backToShowcase}
            </Link>
          </>
        )}
      </AccountScreen>
    );
  }

  // Cotes saisies en centimètres, converties par `core/units`. Une saisie illisible vaut « non renseignée ».
  const meters = { width: fromField(space.width) ?? null, depth: fromField(space.depth) ?? null, height: fromField(space.height) ?? null };
  const verdict = item.dimensions ? projectVerdict(item.dimensions, meters, null, unit) : null;
  const fullSpace = meters.width !== null && meters.depth !== null && meters.height !== null ? { width: meters.width, depth: meters.depth, height: meters.height } : null;
  const chosen = Object.fromEntries(Object.entries(item.materialOptions).flatMap(([part, { options }]) => (options[selection[part] ?? 0] ? [[part, options[selection[part] ?? 0]!]] : [])));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (form.name.trim() === '') return setError(showcaseError('name'));
    if (!EMAIL.test(form.email.trim())) return setError(showcaseError('email'));
    setBusy(true);
    setError(null);
    try {
      await requestQuote(slug, item.id, {
        name: form.name.trim(),
        email: form.email.trim(),
        message: form.message.trim(),
        space: form.joinSpace ? fullSpace : null,
        selection: Object.fromEntries(Object.keys(item.materialOptions).map((part) => [part, selection[part] ?? 0])),
        website: form.website,
      });
      setStep('sent');
    } catch (cause) {
      setError(showcaseError(cause instanceof ApiRequestError ? cause.code : 'internal'));
    } finally {
      setBusy(false);
    }
  };

  const spaceField = (key: 'width' | 'depth' | 'height', label: string) => (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
      <label htmlFor={`sp-${key}`} className={LABEL}>
        {label}
      </label>
      <input id={`sp-${key}`} inputMode="decimal" value={space[key]} onChange={(event) => setSpace({ ...space, [key]: event.target.value })} className={`${FIELD} h-11`} />
    </div>
  );

  return (
    <PublicFrame workshop={load.data.workshop} slug={load.data.slug} brand={load.data.brand} back={{ to: `/v/${slug}`, label: T.allFurniture }}>
      <div className="flex flex-1 flex-col gap-4 lg:flex-row lg:items-stretch lg:gap-6">
        <div className="sf-card sf-rise relative h-[40dvh] min-h-64 overflow-hidden rounded-[2rem] lg:h-auto lg:min-h-140 lg:flex-[999_1_35rem] lg:rounded-[2.5rem]">
          <ProductViewer doc={doc} showDimensions={item.dimensions !== null} autoRotate={false} unit={unit} resetSignal={0} closeUp={closeUp} />
          {closeUp ? (
            <button type="button" onClick={() => setZoom(null)} className="sf-glass absolute right-3.5 bottom-3.5 inline-flex min-h-11 items-center rounded-full px-4 text-[0.8125rem] font-medium">
              {T.wholeView}
            </button>
          ) : null}
          <span className="pointer-events-none absolute top-3.5 left-3.5 inline-flex h-7.5 items-center gap-1.5 rounded-full bg-white/90 px-3 text-xs font-semibold">
            <Box size={13} strokeWidth={2.2} aria-hidden />
            {T.view3d}
          </span>
          {item.dimensions ? (
            <span className="pointer-events-none absolute right-3.5 bottom-3.5 inline-flex h-9 items-center gap-1.5 rounded-full bg-white/88 px-3 text-[0.8125rem] font-semibold">
              <Ruler size={14} aria-hidden />
              {formatDimensions(item.dimensions, unit)}
            </span>
          ) : null}
        </div>

        <main className="sf-glass-strong sf-rise flex flex-col gap-3.5 rounded-[2.125rem] p-4 lg:w-full lg:max-w-117.5 lg:shrink-0 lg:rounded-[2.5rem] lg:px-6.5 lg:pt-7.5 lg:pb-6" style={{ animationDelay: '0.2s' }}>
          {step === 'sent' ? (
            <>
              <h1 className="sf-title text-[2rem] lg:text-[2.875rem]">
                <span>{T.sentTitle[0]}</span>
                <span>
                  {T.sentTitle[1]}
                  <span aria-hidden className="sf-brand-star">
                    *
                  </span>
                </span>
              </h1>
              <p role="status" className="text-[0.9375rem] leading-normal text-[var(--sf-soft)]">
                {T.sentDetail(load.data.workshop)}
              </p>
              <Link to={`/v/${slug}`} className={`${PRIMARY} mt-auto`}>
                {T.backToShowcase}
              </Link>
            </>
          ) : step === 'quote' ? (
            <form onSubmit={(event) => void submit(event)} className="flex flex-1 flex-col gap-3" noValidate>
              <h1 className="sf-title text-[2rem] lg:text-[2.5rem]">
                <span>
                  {T.quoteTitle[0]} {T.quoteTitle[1]}
                  <span aria-hidden className="sf-brand-star">
                    *
                  </span>
                </span>
              </h1>
              <div className="rounded-[1.25rem] bg-white/70 px-3.5 py-2.5">
                <span className="block text-[0.9375rem] font-semibold tracking-tight">{item.name}</span>
                <span className="block text-xs text-[var(--sf-soft)]">
                  {[item.dimensions ? formatDimensions(item.dimensions, unit) : '', describeMaterials(chosen, item.materialOptions)].filter(Boolean).join(' · ')}
                </span>
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="q-name" className={LABEL}>{T.yourName}</label>
                <input id="q-name" autoComplete="name" maxLength={120} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} className={FIELD} />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="q-email" className={LABEL}>{T.yourEmail}</label>
                <input id="q-email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} className={FIELD} />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="q-message" className={LABEL}>{T.yourMessage}</label>
                <textarea id="q-message" rows={4} maxLength={1500} placeholder={T.messagePlaceholder} value={form.message} onChange={(event) => setForm({ ...form, message: event.target.value })} className={`${FIELD} h-auto resize-none py-3 leading-snug`} />
              </div>
              {/* Champ piège : hors de l'écran et du parcours clavier. Un robot le remplit, une personne non. */}
              <div aria-hidden className="absolute -left-[9999px] size-px overflow-hidden">
                <label htmlFor="q-website">Site web</label>
                <input id="q-website" tabIndex={-1} autoComplete="off" value={form.website} onChange={(event) => setForm({ ...form, website: event.target.value })} />
              </div>
              {fullSpace ? (
                <label htmlFor="q-space" className="flex min-h-11 items-center gap-2.5 text-[0.8125rem] leading-snug">
                  <input id="q-space" type="checkbox" checked={form.joinSpace} onChange={(event) => setForm({ ...form, joinSpace: event.target.checked })} className="size-5 shrink-0 accent-[var(--sf-brand)]" />
                  {T.joinSpace(formatSpace(fullSpace, unit) ?? '')}
                </label>
              ) : null}
              <p role="alert" className="min-h-5 text-sm font-medium text-[var(--sf-signal)]">
                {error ?? ''}
              </p>
              <p className="mt-auto text-xs leading-snug text-[var(--sf-soft)]">{T.quoteNote}</p>
              <button type="submit" disabled={busy} aria-busy={busy} className={PRIMARY}>
                {busy ? T.sending : T.sendQuote}
              </button>
              <button type="button" onClick={() => setStep('view')} className="inline-flex min-h-11 items-center self-center text-[0.8125rem] font-medium underline underline-offset-4">
                {T.back}
              </button>
            </form>
          ) : (
            <>
              <span className="sf-glass-dark inline-flex items-center gap-1.5 self-start rounded-full px-3 py-1.5 text-xs font-semibold">
                <Check size={13} strokeWidth={2.2} aria-hidden />
                {T.publishedBy}
              </span>
              <h1 className="sf-title text-[1.75rem] lg:text-[2.875rem]">
                <span>
                  {item.name}
                  <span aria-hidden className="sf-brand-star">
                    *
                  </span>
                </span>
              </h1>
              {item.description ? <p className="text-[0.9375rem] leading-normal text-[var(--sf-soft)]">{item.description}</p> : null}
              <MaterialPicker
                options={item.materialOptions}
                selection={selection}
                onChange={(next, part) => {
                  setSelection(next);
                  // Zoom automatique vers la partie dont la matière vient de changer.
                  setZoom({ part, key: Date.now() });
                }}
              />

              {item.dimensions ? (
                <div className="sf-card flex flex-col gap-2.5 rounded-[1.25rem] px-3.5 py-3">
                  <span className="text-[0.8125rem] font-semibold">{T.spaceTitle}</span>
                  <div className="flex gap-2">
                    {spaceField('width', T.spaceWidth)}
                    {spaceField('depth', T.spaceDepth)}
                    {spaceField('height', T.spaceHeight)}
                  </div>
                  {verdict ? (
                    <div role="status" className="flex flex-wrap items-center gap-2.5">
                      <VerdictPill verdict={verdict} withMargin className="shrink-0" />
                      <span className="min-w-0 flex-1 text-xs leading-snug text-[var(--sf-soft)]">{verdict.detail}</span>
                    </div>
                  ) : (
                    <span className="text-xs leading-snug text-[var(--sf-soft)]">{T.spaceHint}</span>
                  )}
                </div>
              ) : null}

              <div className="flex items-center gap-3 rounded-[1.25rem] border border-dashed border-black/35 px-3.5 py-2.5">
                <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-white/70">
                  <Lock size={18} />
                </span>
                <span className="flex flex-col gap-0.5">
                  <span className="text-sm font-semibold">{T.lockedTitle}</span>
                  <span className="text-xs leading-snug text-[var(--sf-soft)]">{T.lockedDetail}</span>
                </span>
              </div>

              <div className="mt-auto flex flex-col gap-2 pt-1">
                {item.acceptQuotes ? (
                  <button type="button" onClick={() => setStep('quote')} className={PRIMARY}>
                    <Mail size={19} aria-hidden />
                    {T.askQuote}
                  </button>
                ) : (
                  <p className="text-sm text-[var(--sf-soft)]">{T.noQuotes}</p>
                )}
                <p className="text-xs leading-snug text-[var(--sf-soft)]">{T.noPriceNote}</p>
              </div>
            </>
          )}
        </main>
      </div>
    </PublicFrame>
  );
}
