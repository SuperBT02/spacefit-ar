import { MAX_WORKSHOP_MATERIALS, type WorkshopMaterial } from '@spacefit/contracts';
import { MATERIAL_FAMILIES, MATERIAL_FAMILY_LABELS, MATERIAL_LIBRARY, type MaterialPreset } from '@spacefit/core/scene/materials';
import { Check, ChevronLeft } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate } from 'react-router';
import { ApiRequestError } from '@/features/account/api';
import { AccountScreen } from '@/features/account/components/AccountScreen';
import { WorkshopNav } from '@/features/account/components/WorkshopNav';
import { useSessionStore } from '@/features/account/sessionStore';
import { materialSwatchStyle } from '@/features/materials/MaterialLibraryGrid';
import { cn } from '@/lib/cn';
import { fetchWorkshopMaterials, saveWorkshopMaterials } from './api';
import { SHOWCASE_TEXT as T, showcaseError } from './messages';

interface MaterialCardProps {
  preset: MaterialPreset;
  /** `undefined` : pas dans la palette. Sinon le nom donné par l'atelier (vide = celui de la bibliothèque). */
  label: string | undefined;
  full: boolean;
  onToggle: () => void;
  onRename: (label: string) => void;
}

function MaterialCard({ preset, label, full, onToggle, onRename }: MaterialCardProps) {
  const chosen = label !== undefined;
  return (
    <li className={cn('sf-card flex min-w-0 flex-col gap-2 rounded-3xl p-2.5', chosen && 'outline-2 -outline-offset-2 outline-[var(--sf-ink)]')}>
      <button type="button" aria-pressed={chosen} disabled={!chosen && full} onClick={onToggle} className="flex min-h-13 items-center gap-3 text-left disabled:opacity-50">
        <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-2xl border border-black/15" style={materialSwatchStyle(preset)}>
          {chosen ? (
            <span className="grid size-6 place-items-center rounded-full bg-white text-black">
              <Check size={14} strokeWidth={2.6} />
            </span>
          ) : null}
        </span>
        <span className="flex min-w-0 flex-col gap-px">
          <span className="truncate text-[0.9375rem] font-semibold tracking-tight">{preset.label}</span>
          <span className="line-clamp-2 text-xs leading-snug text-[var(--sf-soft)]">{preset.note}</span>
        </span>
      </button>
      {chosen ? (
        <input
          aria-label={T.materialsNameFor(preset.label)}
          value={label}
          maxLength={40}
          placeholder={T.materialsNamePlaceholder}
          onChange={(event) => onRename(event.target.value)}
          className="h-11 w-full min-w-0 rounded-2xl border border-white/90 bg-white/70 px-3 text-sm"
        />
      ) : null}
    </li>
  );
}

/**
 * Matières de l'atelier : l'artisan coche, dans la bibliothèque, celles qu'il travaille. Ce sont
 * les seules qu'il pourra ensuite proposer au client sur un meuble publié.
 */
export function MaterialsPage() {
  const sessionStatus = useSessionStore((state) => state.status);
  const orgId = useSessionStore((state) => state.organizations[0]?.id);
  // Ordre d'ajout conservé : c'est l'ordre dans lequel l'atelier verra ses matières.
  const [chosen, setChosen] = useState<Map<string, string> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!orgId) return;
    let cancelled = false;
    fetchWorkshopMaterials(orgId).then(
      (loaded) => !cancelled && setChosen(new Map(loaded.map((entry) => [entry.material, entry.label ?? '']))),
      (cause: unknown) => !cancelled && setError(showcaseError(cause instanceof ApiRequestError ? cause.code : 'internal')),
    );
    return () => {
      cancelled = true;
    };
  }, [orgId]);

  if (sessionStatus === 'signed-out') return <Navigate to="/connexion" replace />;

  const change = (update: (next: Map<string, string>) => void) => {
    if (!chosen) return;
    const next = new Map(chosen);
    update(next);
    setChosen(next);
    setMessage(null);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!orgId || !chosen) return;
    const materials: WorkshopMaterial[] = [...chosen].map(([material, label]) => ({ material, label: label.trim() === '' ? null : label.trim() }));
    setBusy(true);
    setError(null);
    saveWorkshopMaterials(orgId, materials)
      .then(
        (saved) => {
          setChosen(new Map(saved.map((entry) => [entry.material, entry.label ?? ''])));
          setMessage(T.materialsSaved(saved.length));
        },
        (cause: unknown) => setError(showcaseError(cause instanceof ApiRequestError ? cause.code : 'internal')),
      )
      .finally(() => setBusy(false));
  };

  const full = (chosen?.size ?? 0) >= MAX_WORKSHOP_MATERIALS;
  return (
    <AccountScreen layout="page" className="pb-44 lg:gap-7 lg:pb-28">
      <WorkshopNav current="showcase" />
      <div className="flex flex-col gap-2 lg:pt-3">
        <Link to="/vitrine" className="inline-flex min-h-11 items-center gap-2 self-start text-sm font-medium">
          <ChevronLeft size={18} aria-hidden />
          {T.brandBack}
        </Link>
        <h1 className="sf-title text-[2.5rem] lg:text-[3.5rem]">
          <span>
            {T.materialsTitle}
            <span aria-hidden className="sf-star">
              *
            </span>
          </span>
        </h1>
        <p className="max-w-[60ch] text-sm leading-snug text-[var(--sf-soft)]">{T.materialsLead}</p>
      </div>

      {chosen ? (
        <form onSubmit={submit} className="flex flex-col gap-6">
          {MATERIAL_FAMILIES.map((family) => {
            const presets = MATERIAL_LIBRARY.filter((preset) => preset.family === family);
            const count = presets.filter((preset) => chosen.has(preset.id)).length;
            return (
              <section key={family} aria-labelledby={`family-${family}`} className="flex flex-col gap-2.5">
                <h2 id={`family-${family}`} className="flex items-baseline gap-2.5 text-xl font-semibold tracking-tight">
                  {MATERIAL_FAMILY_LABELS[family]}
                  <span className="text-sm font-medium text-[var(--sf-soft)]">{T.materialsCount(count, presets.length)}</span>
                </h2>
                <ul className="m-0 grid list-none grid-cols-1 gap-2 p-0 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {presets.map((preset) => (
                    <MaterialCard
                      key={preset.id}
                      preset={preset}
                      label={chosen.get(preset.id)}
                      full={full}
                      onToggle={() => change((next) => (next.has(preset.id) ? next.delete(preset.id) : next.set(preset.id, '')))}
                      onRename={(label) => change((next) => next.set(preset.id, label))}
                    />
                  ))}
                </ul>
              </section>
            );
          })}
          <div className="sf-glass-strong fixed inset-x-4 bottom-22 z-10 mx-auto flex max-w-xl flex-wrap items-center justify-between gap-3 rounded-[1.75rem] p-2.5 pl-5 lg:bottom-6">
            <span role="status" className="text-sm">
              {message ?? T.materialsChosen(chosen.size)}
            </span>
            <button type="submit" disabled={busy} aria-busy={busy} className="sf-glass-dark inline-flex min-h-12 items-center rounded-full px-6 text-[0.9375rem] font-medium disabled:opacity-60">
              {T.materialsSave}
            </button>
          </div>
        </form>
      ) : null}
      {error ? <p role="alert" className="text-sm font-medium text-[var(--sf-signal)]">{error}</p> : null}
    </AccountScreen>
  );
}
