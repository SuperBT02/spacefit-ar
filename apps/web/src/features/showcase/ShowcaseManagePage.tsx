import type { MaterialOptions, MaterialRef, ShowcaseItem, ShowcaseListResponse, WorkshopMaterial } from '@spacefit/contracts';
import { formatDimensions } from '@spacefit/core/units';
import { ArrowUpRight, Eye } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, Navigate } from 'react-router';
import { ApiRequestError } from '@/features/account/api';
import { AccountScreen } from '@/features/account/components/AccountScreen';
import { CreationThumb } from '@/features/account/components/CreationThumb';
import { WorkshopNav } from '@/features/account/components/WorkshopNav';
import { useSessionStore } from '@/features/account/sessionStore';
import { useSyncStore } from '@/features/account/syncStore';
import { cn } from '@/lib/cn';
import { listCreations, type StoredCreation } from '@/lib/persistence/creations';
import { usePrefsStore } from '@/stores/prefsStore';
import { fetchShowcase, fetchWorkshopMaterials, publishItem, unpublishItem } from './api';
import { documentParts, refLabel, refSwatch, sameRef } from './materials';
import { SHOWCASE_TEXT as T, showcaseError } from './messages';

const FIELD = 'h-12.5 w-full min-w-0 rounded-2xl border border-white/90 bg-white/70 px-3.5 text-[0.9375rem]';
const LABEL = 'text-xs font-medium text-[var(--sf-soft)]';


interface PublishPanelProps {
  orgId: string;
  creation: StoredCreation;
  item: ShowcaseItem | undefined;
  /** Matières de l'atelier : les seules proposables au client, en plus de celle du meuble. */
  palette: WorkshopMaterial[];
  onSaved: (message: string) => void;
}

function PublishPanel({ orgId, creation, item, palette, onSaved }: PublishPanelProps) {
  const library = useMemo<MaterialRef[]>(() => palette.map((entry) => ({ material: entry.material })), [palette]);
  // Le nom donné par l'atelier prime sur celui de la bibliothèque.
  const nameOf = (ref: MaterialRef): string => palette.find((entry) => entry.material === ref.material && !ref.finish && !ref.tint)?.label ?? refLabel(ref);
  const unit = usePrefsStore((state) => state.unit);
  const parts = useMemo(() => documentParts(creation.doc), [creation.doc]);
  const [name, setName] = useState(item?.name ?? creation.doc.name);
  const [description, setDescription] = useState(item?.description ?? '');
  const [showDimensions, setShowDimensions] = useState(item?.showDimensions ?? true);
  const [acceptQuotes, setAcceptQuotes] = useState(item?.acceptQuotes ?? true);
  // Par partie : la matière du meuble (toujours proposée, en premier), puis celles que l'artisan ajoute.
  const [offered, setOffered] = useState<Record<string, MaterialRef[]>>(() =>
    Object.fromEntries(parts.map(({ part, current }) => [part, item?.materialOptions[part]?.options ?? [current]])),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = (part: string, ref: MaterialRef, current: MaterialRef) => {
    if (sameRef(ref, current)) return;
    const list = offered[part] ?? [current];
    const next = list.some((entry) => sameRef(entry, ref)) ? list.filter((entry) => !sameRef(entry, ref)) : [...list, ref].slice(0, 12);
    setOffered({ ...offered, [part]: next });
  };

  const run = async (action: () => Promise<string>) => {
    setBusy(true);
    setError(null);
    try {
      onSaved(await action());
    } catch (cause) {
      setError(showcaseError(cause instanceof ApiRequestError ? cause.code : 'internal'));
    } finally {
      setBusy(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    // Une partie sans autre matière que la sienne n'offre aucun choix : elle n'est pas envoyée.
    const materialOptions: MaterialOptions = Object.fromEntries(
      parts.filter(({ part }) => (offered[part]?.length ?? 0) > 1).map(({ part }) => [part, { label: part.charAt(0).toUpperCase() + part.slice(1), options: offered[part] ?? [] }]),
    );
    void run(async () => {
      await publishItem(orgId, { creationId: creation.doc.id, name, description, materialOptions, showDimensions, acceptQuotes });
      return T.published;
    });
  };

  const live = item !== undefined && item.publishedAt !== null;
  return (
    <form onSubmit={submit} className="sf-glass sf-rise flex w-full min-w-0 flex-[1_1_25rem] flex-col gap-3 rounded-[2.125rem] p-5.5 lg:max-w-120">
      <span className="grid aspect-[760/520] place-items-center overflow-hidden rounded-3xl bg-white/70">
        <CreationThumb blob={creation.thumbnail ?? null} className="size-full object-contain" />
      </span>
      <h2 className="text-[1.625rem] font-semibold tracking-tight">{live ? T.updateTitle : T.publishTitle}</h2>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="pub-name" className={LABEL}>{T.shownName}</label>
        <input id="pub-name" value={name} maxLength={80} onChange={(event) => setName(event.target.value)} className={FIELD} />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="pub-desc" className={LABEL}>{T.shortDescription}</label>
        <input id="pub-desc" value={description} maxLength={300} onChange={(event) => setDescription(event.target.value)} className={FIELD} />
      </div>

      {parts.length > 0 ? (
        <fieldset className="flex flex-col gap-2">
          <legend className={`${LABEL} pb-1.5`}>{T.offeredMaterials}</legend>
          {parts.map(({ part, current }) => (
            <div key={part} role="group" aria-label={T.partLabel(part)} className="flex flex-col gap-1.5">
              <span className="text-xs text-[var(--sf-muted)]">{T.partLabel(part)}</span>
              <div className="flex flex-wrap gap-1.5">
                {[current, ...library.filter((ref) => !sameRef(ref, current)), ...(offered[part] ?? []).filter((ref) => !sameRef(ref, current) && !library.some((entry) => sameRef(entry, ref)))].map((ref) => {
                  const on = (offered[part] ?? [current]).some((entry) => sameRef(entry, ref));
                  return (
                    <button
                      key={`${ref.material}:${ref.tint ?? ''}`}
                      type="button"
                      aria-pressed={on}
                      disabled={sameRef(ref, current)}
                      onClick={() => toggle(part, ref, current)}
                      className={cn('inline-flex min-h-11 items-center gap-2 rounded-full pr-3.5 pl-2 text-[0.8125rem] font-medium', on ? 'bg-white/85 outline-2 -outline-offset-2 outline-[var(--sf-ink)]' : 'bg-white/45')}
                    >
                      <span aria-hidden className="size-6 rounded-full border border-black/20" style={{ background: refSwatch(ref) }} />
                      {nameOf(ref)}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          <span className="text-xs leading-snug text-[var(--sf-soft)]">{palette.length === 0 ? T.paletteEmpty : T.offeredHint}</span>
          <Link to="/atelier/matieres" className="inline-flex min-h-11 items-center self-start text-sm font-medium underline underline-offset-4">
            {T.paletteLink}
          </Link>
        </fieldset>
      ) : null}

      <div className="flex flex-col">
        <label htmlFor="pub-dims" className="flex min-h-11 items-center gap-2.5 text-sm">
          <input id="pub-dims" type="checkbox" checked={showDimensions} onChange={(event) => setShowDimensions(event.target.checked)} className="size-5 shrink-0 accent-[var(--sf-ink)]" />
          {T.showDimensions}
        </label>
        <label htmlFor="pub-quotes" className="flex min-h-11 items-center gap-2.5 text-sm">
          <input id="pub-quotes" type="checkbox" checked={acceptQuotes} onChange={(event) => setAcceptQuotes(event.target.checked)} className="size-5 shrink-0 accent-[var(--sf-ink)]" />
          {T.acceptQuotes}
        </label>
      </div>
      <p className="text-xs leading-snug text-[var(--sf-soft)]">{T.publishNote}</p>
      {item ? <span className="text-xs text-[var(--sf-muted)]">{formatDimensions(item.dimensions, unit)}</span> : null}
      <p role="alert" className="min-h-5 text-sm font-medium text-[var(--sf-signal)]">
        {error ?? ''}
      </p>
      <button type="submit" disabled={busy || name.trim() === ''} aria-busy={busy} className="sf-glass-dark mt-auto flex min-h-14 items-center justify-center gap-2.5 rounded-full text-base font-medium disabled:opacity-60">
        <Eye size={19} aria-hidden />
        {busy ? T.publishing : live ? T.update : T.publish}
      </button>
      {live ? (
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await unpublishItem(orgId, item.id);
              return T.unpublished;
            })
          }
          className="inline-flex min-h-11 items-center self-center text-[0.8125rem] font-medium underline underline-offset-4"
        >
          {T.unpublish}
        </button>
      ) : null}
    </form>
  );
}

/** L'atelier choisit les meubles de sa vitrine publique : publication, matières proposées, retrait. */
export function ShowcaseManagePage() {
  const sessionStatus = useSessionStore((state) => state.status);
  const orgId = useSessionStore((state) => state.organizations[0]?.id);
  const runSync = useSyncStore((state) => state.run);
  const [creations, setCreations] = useState<StoredCreation[] | null>(null);
  const [showcase, setShowcase] = useState<ShowcaseListResponse | null>(null);
  const [palette, setPalette] = useState<WorkshopMaterial[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!orgId) return;
    try {
      const [list, materials] = await Promise.all([fetchShowcase(orgId), fetchWorkshopMaterials(orgId)]);
      setShowcase(list);
      setPalette(materials);
    } catch (cause) {
      setError(showcaseError(cause instanceof ApiRequestError ? cause.code : 'internal'));
    }
  }, [orgId]);

  useEffect(() => {
    if (!orgId) return;
    let cancelled = false;
    // La publication lit la création EN BASE : on s'assure d'abord que l'atelier est à jour.
    void runSync(orgId)
      .catch(() => undefined)
      .then(() => listCreations())
      .then((stored) => !cancelled && setCreations(stored.filter((creation) => creation.doc.rootIds.length > 0)));
    void reload();
    return () => {
      cancelled = true;
    };
  }, [orgId, runSync, reload]);

  if (sessionStatus === 'signed-out') return <Navigate to="/connexion" replace />;

  const items = new Map((showcase?.items ?? []).map((item) => [item.creationId, item] as const));
  const publishedCount = (showcase?.items ?? []).filter((item) => item.publishedAt !== null).length;
  const selected = creations?.find((creation) => creation.doc.id === selectedId) ?? null;

  return (
    <AccountScreen layout="page" className="pb-28 lg:gap-7 lg:pb-12">
      <WorkshopNav current="showcase" />
      <div className="flex flex-wrap items-end justify-between gap-4 lg:pt-3">
        <h1 className="sf-title text-[2.5rem] lg:text-[3.5rem]">
          <span>
            {T.manageTitle}
            <span aria-hidden className="sf-star">
              *
            </span>
          </span>
        </h1>
        {showcase ? (
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex h-10 items-center gap-1.5 rounded-full bg-white/90 px-3.5 text-xs font-semibold">
              <Eye size={14} aria-hidden />
              {T.publishedOf(publishedCount, showcase.limit)}
            </span>
            <Link to="/atelier/matieres" className="sf-glass inline-flex min-h-12 items-center rounded-full px-5 text-[0.9375rem] font-medium">
              {T.paletteLink}
            </Link>
            <Link to="/atelier/marque" className="sf-glass inline-flex min-h-12 items-center rounded-full px-5 text-[0.9375rem] font-medium">
              {T.brandLink}
            </Link>
            <Link to={`/v/${showcase.slug}`} className="sf-glass inline-flex min-h-12 items-center gap-2 rounded-full px-5 text-[0.9375rem] font-medium">
              {T.seeMyShowcase}
              <ArrowUpRight size={17} aria-hidden />
            </Link>
          </div>
        ) : null}
      </div>

      {error ? <p role="alert" className="text-sm font-medium text-[var(--sf-signal)]">{error}</p> : null}
      {message ? <p role="status" className="text-sm text-[var(--sf-soft)]">{message}</p> : null}

      <div className="flex flex-wrap items-start gap-6">
        <section aria-label={T.manageTitle} className="sf-glass sf-rise flex min-w-0 flex-[999_1_32rem] flex-col gap-2 rounded-[2.125rem] p-3.5">
          {creations && creations.length === 0 ? <p className="p-3 text-sm leading-snug text-[var(--sf-soft)]">{T.noCreations}</p> : null}
          {(creations ?? []).map((creation) => {
            const item = items.get(creation.doc.id);
            const live = item !== undefined && item.publishedAt !== null;
            return (
              <button
                key={creation.doc.id}
                type="button"
                aria-pressed={creation.doc.id === selectedId}
                onClick={() => {
                  setSelectedId(creation.doc.id);
                  setMessage(null);
                }}
                className={cn('flex min-h-19 items-center gap-3 rounded-[1.375rem] p-2 pr-3.5 text-left', creation.doc.id === selectedId ? 'bg-white/80 outline-2 -outline-offset-2 outline-[var(--sf-ink)]' : 'bg-white/45')}
              >
                <span className="grid h-15.5 w-19.5 shrink-0 place-items-center overflow-hidden rounded-2xl bg-white/80">
                  <CreationThumb blob={creation.thumbnail ?? null} className="size-full object-contain" />
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate text-[0.9375rem] font-semibold tracking-tight">{item?.name ?? creation.doc.name}</span>
                  {item && item.newQuotes > 0 ? <span className="text-xs text-[var(--sf-soft)]">{T.newQuotes(item.newQuotes)}</span> : null}
                </span>
                {!live ? (
                  <span className="text-[0.8125rem] text-[var(--sf-muted)]">{T.stateOff}</span>
                ) : (
                  <span className="sf-glass-dark inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-semibold">
                    <Eye size={13} aria-hidden />
                    {T.statePublished}
                  </span>
                )}
              </button>
            );
          })}
        </section>

        {selected && orgId ? (
          <PublishPanel
            key={`${selected.doc.id}:${items.get(selected.doc.id)?.updatedAt ?? ''}`}
            orgId={orgId}
            creation={selected}
            item={items.get(selected.doc.id)}
            palette={palette}
            onSaved={(text) => {
              setMessage(text);
              void reload();
            }}
          />
        ) : (
          <p className="sf-glass flex-[1_1_25rem] rounded-[2.125rem] p-5.5 text-sm leading-snug text-[var(--sf-soft)] lg:max-w-120">{T.pickOne}</p>
        )}
      </div>
    </AccountScreen>
  );
}
