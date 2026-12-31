import { Camera } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { RENDER_AMBIANCES, RENDER_ANGLES, RENDER_FORMATS, type ListRendersResponse, type Render, type RenderRecipe } from '@spacefit/contracts';
import { computeExactBounds } from '@spacefit/core/csg';
import type { SceneDocument } from '@spacefit/core/scene';
import { formatDimensions } from '@spacefit/core/units';
import { ApiRequestError } from '@/features/account/api';
import { uploadFile } from '@/features/assets/api';
import { cn } from '@/lib/cn';
import { usePrefsStore } from '@/stores/prefsStore';
import { Button } from '@/ui';
import { createRender, fetchRenderFile, fetchRenders, startRender } from './api';
import { AMBIANCE_LABEL, ANGLE_LABEL, FORMAT_LABEL, recipeLabel, RENDER_TEXT as T, renderCounter, renderFailureText, stateText } from './messages';

interface RenderPanelProps {
  orgId: string;
  /** Nom du meuble, pour le retrouver dans la liste des rendus. */
  label: string;
  /** Construit le document à rendre, au moment du clic : le réglage affiché, pas un état passé. */
  build: () => SceneDocument;
}

type Step = 'idle' | 'preparing' | 'sending' | 'starting';
const POLL_MS = 4000;
const SHOWN = 6;

/**
 * Rendu photoréaliste d'un meuble (EF-34). Le navigateur exporte le modèle exact (GLB), le
 * mesure, puis l'envoie par lien signé : le moteur de rendu le remesure et ne produit aucune
 * image si les cotes diffèrent. Un rendu qui échoue n'est pas décompté.
 */
export function RenderPanel({ orgId, label, build }: RenderPanelProps) {
  const id = useId();
  const unit = usePrefsStore((state) => state.unit);
  const [recipe, setRecipe] = useState<RenderRecipe>({ ambiance: 'studio', angle: 'three_quarter', format: 'landscape' });
  const [data, setData] = useState<ListRendersResponse | null>(null);
  const [step, setStep] = useState<Step>('idle');
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState<{ render: Render; url: string } | null>(null);
  const alive = useRef(true);

  const load = useCallback(
    () =>
      fetchRenders(orgId).then(
        (next) => {
          if (alive.current) setData(next);
        },
        () => undefined,
      ),
    [orgId],
  );

  useEffect(() => {
    alive.current = true;
    void load();
    return () => {
      alive.current = false;
    };
  }, [load]);

  // Tant qu'un rendu est en cours, la liste se relit. `setTimeout`, pas `requestAnimationFrame` : l'onglet peut être en arrière-plan.
  const waiting = data?.renders.some((render) => render.state === 'queued') ?? false;
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => void load(), POLL_MS);
    return () => clearTimeout(timer);
  }, [waiting, data, load]);

  if (!data) return null;
  const { usage } = data;
  const blocked = usage.paused || usage.used >= usage.limit;
  const busy = step !== 'idle';

  const launch = async () => {
    setError(null);
    try {
      setStep('preparing');
      const doc = build();
      // Chargé à la demande : l'export GLB n'alourdit pas l'ouverture de la page.
      const { exportModel } = await import('@/features/ar/exportModel');
      const model = await exportModel(doc, 'glb');
      const created = await createRender(orgId, {
        label: label.slice(0, 120),
        recipe,
        dimensions: computeExactBounds(doc).size,
        sizeBytes: model.size,
        idempotencyKey: crypto.randomUUID(),
      });
      setStep('sending');
      await uploadFile(created.upload, model, () => undefined);
      setStep('starting');
      await startRender(orgId, created.render.id);
    } catch (cause) {
      if (alive.current) setError(renderFailureText(cause instanceof ApiRequestError ? cause.code : 'internal', usage.resumesAt));
    }
    if (alive.current) setStep('idle');
    await load();
  };

  const open = async (render: Render) => {
    try {
      const file = await fetchRenderFile(orgId, render.id);
      if (alive.current) setShown({ render, url: file.url });
    } catch {
      if (alive.current) setError('L’image n’a pas pu être ouverte. Réessayez.');
    }
  };

  const group = <K extends keyof RenderRecipe>(key: K, legend: string, options: readonly RenderRecipe[K][], labels: Record<RenderRecipe[K], string>) => (
    <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
      <legend className="pb-2 text-sm font-semibold">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={recipe[key] === option}
            disabled={busy}
            onClick={() => setRecipe((current) => ({ ...current, [key]: option }))}
            className={cn('min-h-11 rounded-full px-4 text-sm font-medium', recipe[key] === option ? 'sf-glass-dark' : 'border border-line-strong bg-surface text-ink')}
          >
            {labels[option]}
          </button>
        ))}
      </div>
    </fieldset>
  );

  return (
    <section aria-labelledby={`${id}-title`} className="sf-card flex flex-col gap-4 rounded-card p-5">
      <header className="flex flex-col gap-1">
        <h2 id={`${id}-title`} className="flex items-center gap-2 text-lg font-semibold tracking-tight">
          <Camera size={18} aria-hidden />
          {T.title}
        </h2>
        <p className="text-sm text-ink-soft">{T.intro}</p>
      </header>

      {!data.enabled ? (
        <p className="text-sm text-ink-soft">{T.disabled}</p>
      ) : (
        <>
          {group('ambiance', T.ambiance, RENDER_AMBIANCES, AMBIANCE_LABEL)}
          {group('angle', T.angle, RENDER_ANGLES, ANGLE_LABEL)}
          {group('format', T.format, RENDER_FORMATS, FORMAT_LABEL)}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <p className="rounded-full bg-surface/90 px-3 py-1.5 text-xs font-semibold">{renderCounter(usage.used, usage.limit)}</p>
            <Button disabled={busy || blocked} onClick={() => void launch()}>
              {step === 'preparing' ? T.preparing : step === 'sending' ? T.sending : step === 'starting' ? T.starting : T.launch}
            </Button>
          </div>
          <p className="text-xs text-muted">{T.failedFree}</p>
          {blocked && <p className="rounded-2xl bg-accent-soft px-4 py-3 text-sm text-ink">{renderFailureText(usage.paused ? 'renders_paused' : 'render_quota_reached', usage.resumesAt)}</p>}
        </>
      )}
      <p role="status" className="rounded-2xl bg-accent-soft px-4 py-3 text-sm text-ink empty:hidden">
        {error}
      </p>

      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-semibold">{T.list}</h3>
        {data.renders.length === 0 ? (
          <p className="text-sm text-ink-soft">{T.empty}</p>
        ) : (
          <ul className="m-0 flex list-none flex-col p-0" aria-live="polite">
            {data.renders.slice(0, SHOWN).map((render) => (
              <li key={render.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-2.5">
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="truncate text-sm font-semibold">{render.label}</span>
                  <span className="text-xs text-muted">
                    {recipeLabel(render.recipe)} · {formatDimensions(render.dimensions, unit)}
                  </span>
                  <span className="text-xs text-ink-soft">{stateText(render)}</span>
                </span>
                {render.state === 'succeeded' && (
                  <Button variant="secondary" onClick={() => void open(render)}>
                    {T.open}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {shown && (
        <figure className="m-0 flex flex-col gap-2.5">
          <img src={shown.url} alt={`${shown.render.label}, rendu photoréaliste, ${recipeLabel(shown.render.recipe)}`} className="w-full rounded-2xl" />
          <figcaption className="flex flex-wrap items-center justify-between gap-2.5">
            <span className="text-sm font-semibold">
              {shown.render.label} · {formatDimensions(shown.render.dimensions, unit)}
            </span>
            <span className="flex flex-wrap gap-2">
              <a href={shown.url} target="_blank" rel="noreferrer" className="sf-glass inline-flex min-h-11.5 items-center rounded-full px-5 text-sm font-medium">
                {T.download}
              </a>
              <Button variant="secondary" onClick={() => setShown(null)}>
                {T.close}
              </Button>
            </span>
          </figcaption>
        </figure>
      )}
    </section>
  );
}
