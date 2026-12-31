import { ArrowLeft, BookmarkPlus, Check, Minus, PencilRuler, PersonStanding, Plus, Ruler, Scan, ScanLine, Scissors, SlidersHorizontal } from 'lucide-react';
import { produce } from 'immer';
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { centerGroupPivots } from '@spacefit/core/commands';
import { countPrimitives, createDocumentId, type SceneDocument } from '@spacefit/core/scene';
import { formatDimensions } from '@spacefit/core/units';
import { useSessionStore } from '@/features/account/sessionStore';
import { AssistantPanel } from '@/features/assistant/AssistantPanel';
import { FinishSwatch } from '@/features/catalog/components/FinishSwatch';
import { PhoneHandoff } from '@/features/catalog/components/PhoneHandoff';
import { ProductViewer } from '@/features/catalog/components/ProductViewer';
import type { Finish } from '@/features/catalog/data/types';
import { FitVerdictCard } from '@/features/fit/FitVerdictCard';
import { RenderPanel } from '@/features/render/RenderPanel';
import { cn } from '@/lib/cn';
import { formatPrice } from '@/lib/format';
import { saveCreation } from '@/lib/persistence/creations';
import { useMediaQuery } from '@/lib/useMediaQuery';
import type { SpaceCm } from '@/stores/fitStore';
import { usePrefsStore } from '@/stores/prefsStore';
import { getThumbnail } from '@/three/thumbnails';
import { Button, ButtonLink, IconButton, NumberField } from '@/ui';
import { defaultValues, findModel, normalizeValues, PARAMETRIC_MODELS, readConfiguration, writeConfiguration } from './models';
import type { CountParam, LengthParam, ParametricModel, ParamValues, ToggleParam } from './types';

/** Où retrouver une création enregistrée : l'atelier (cible saas, synchronisé) ou l'appareil (démo). */
const CREATIONS_PATH = import.meta.env.VITE_TARGET === 'saas' ? '/atelier/creations' : '/creations';

/** L'assistant de cotes passe par l'API : il n'existe que dans la cible saas, pour un artisan connecté. */
const SAAS = import.meta.env.VITE_TARGET === 'saas';

/** Jeu laissé de chaque côté quand on ajuste le meuble à l'emplacement (cm au total). */
const FIT_CLEARANCE = 2;

export function ConfiguratorPage() {
  const { modelId } = useParams();
  const model = findModel(modelId);
  if (!model) return <ModelPicker />;
  // `key` : changer de modèle repart de ses propres réglages.
  return <Configurator key={model.id} model={model} />;
}

/* ── Réglage d'un modèle ──────────────────────────────────────────────────────────────── */

function Configurator({ model }: { model: ParametricModel }) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const unit = usePrefsStore((state) => state.unit);
  const desktop = useMediaQuery('(pointer: fine) and (min-width: 1024px)');
  const [config, setConfig] = useState(() => readConfiguration(model, params));
  const [showDimensions, setShowDimensions] = useState(true);
  const [context, setContext] = useState(true);
  const [resetSignal, setResetSignal] = useState(0);
  const [saving, setSaving] = useState(false);
  // Résultat du dernier enregistrement, valable pour le réglage enregistré seulement.
  const [lastSave, setLastSave] = useState<{ query: string; state: 'done' | 'failed' } | null>(null);
  const { values, finish } = config;
  const orgId = useSessionStore((state) => (SAAS ? state.organizations.find((organization) => organization.status === 'active')?.id : undefined));

  const update = (patch: Readonly<Record<string, number>>) => setConfig((current) => ({ ...current, values: normalizeValues(model, { ...current.values, ...patch }) }));

  // L'adresse suit les réglages (lien partageable, QR code) sans être réécrite à chaque
  // cran du curseur : les navigateurs limitent le rythme de ces mises à jour.
  const query = writeConfiguration(model, values, finish);
  const written = useRef(query);
  useEffect(() => {
    const timer = setTimeout(() => {
      written.current = query;
      setParams(query, { replace: true });
    }, 250);
    return () => clearTimeout(timer);
  }, [query, setParams]);

  // L'adresse a changé sans nous (lien ouvert, retour arrière) : les réglages la suivent.
  const incoming = params.toString();
  useEffect(() => {
    if (incoming === written.current) return;
    written.current = incoming;
    const next = readConfiguration(model, new URLSearchParams(incoming));
    setConfig((current) => (writeConfiguration(model, next.values, next.finish) === writeConfiguration(model, current.values, current.finish) ? current : next));
  }, [incoming, model]);

  // La 3D se reconstruit en différé : le curseur reste fluide pendant le glisser.
  const deferredValues = useDeferredValue(values);
  const doc = useMemo(() => model.build(deferredValues, finish.materials), [model, deferredValues, finish]);
  const size = model.dimensions(values);
  const notes = model.describe(values);
  const arPath = `/ar?modele=${model.id}&${query}`;

  const adjustToSpace = (space: SpaceCm) => {
    const patch: Record<string, number> = {};
    if (space.width !== null) patch.l = space.width - FIT_CLEARANCE;
    if (space.depth !== null) patch.p = space.depth;
    if (space.height !== null) patch.h = space.height - FIT_CLEARANCE;
    update(patch);
  };

  /** Enregistre le meuble réglé comme une création de l'appareil ; rend son identifiant. */
  const saveAsCreation = async (): Promise<string> => {
    const now = Date.now();
    const source = model.build(values, finish.materials);
    const copy: SceneDocument = {
      ...source,
      id: createDocumentId(),
      // Les cotes dans le nom : deux réglages du même modèle restent reconnaissables dans une liste.
      name: `${model.name} sur-mesure ${formatDimensions(size, unit)}`,
      meta: { source: 'studio', createdAt: now, updatedAt: now },
    };
    // Comme pour un meuble du catalogue : le pivot de chaque calque revient en son centre.
    const creation = produce(copy, (draft) => centerGroupPivots()(draft as SceneDocument));
    const thumbnail = await import('@/three/thumbnails').then(({ renderDocumentImage }) => renderDocumentImage(creation)).catch(() => null);
    await saveCreation({ doc: creation, size, pieceCount: countPrimitives(creation), thumbnail, updatedAt: now });
    return creation.id;
  };

  const saved = lastSave?.query === query ? lastSave.state : null;

  const openInStudio = async () => {
    setSaving(true);
    try {
      navigate(`/studio?id=${await saveAsCreation()}`);
    } catch (error) {
      console.error('Enregistrement du modèle impossible :', error);
      setSaving(false);
    }
  };

  const saveOnly = async () => {
    setSaving(true);
    try {
      await saveAsCreation();
      setLastSave({ query, state: 'done' });
    } catch (error) {
      console.error('Enregistrement du modèle impossible :', error);
      setLastSave({ query, state: 'failed' });
    }
    setSaving(false);
  };

  return (
    <div className="mx-auto w-full max-w-7xl px-4 pt-4 pb-10 sm:px-6 lg:px-8 lg:pt-8">
      <Link to="/sur-mesure" className="mb-4 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-ink-soft hover:text-ink">
        <ArrowLeft size={16} aria-hidden />
        Modèles réglables
      </Link>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] lg:gap-10">
        <div className="lg:sticky lg:top-24 lg:self-start">
          <div className="relative h-[48dvh] min-h-80 overflow-hidden rounded-card border border-line bg-linear-to-b from-surface to-sunken lg:h-[calc(100dvh-9rem)] lg:max-h-[46rem]">
            <ProductViewer doc={doc} showDimensions={showDimensions} autoRotate={false} unit={unit} resetSignal={resetSignal} context={context} />
            <div className="absolute top-3 right-3 flex flex-col gap-2">
              <IconButton label={showDimensions ? 'Masquer les cotes' : 'Afficher les cotes'} active={showDimensions} onClick={() => setShowDimensions((value) => !value)}>
                <Ruler size={18} aria-hidden />
              </IconButton>
              <IconButton
                label={context ? 'Retirer la silhouette et le décor' : 'Voir l’échelle : silhouette de 1,75 m et décor'}
                active={context}
                onClick={() => setContext((value) => !value)}
              >
                <PersonStanding size={19} aria-hidden />
              </IconButton>
              <IconButton label="Recentrer la vue" onClick={() => setResetSignal((value) => value + 1)}>
                <Scan size={18} aria-hidden />
              </IconButton>
            </div>
            <p className="pointer-events-none absolute bottom-3 left-3 rounded-full bg-surface/90 px-3.5 py-1.5 text-sm font-semibold backdrop-blur" aria-live="polite">
              {formatDimensions(size, unit)}
              <span className="ml-1.5 text-xs font-normal text-muted">L × P × H</span>
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-6">
          <header>
            <p className="text-sm font-semibold text-brand">
              {model.maker} <span className="font-normal text-muted">· {model.kind}</span>
            </p>
            <h1 className="mt-1 text-4xl font-semibold tracking-tight">{model.name}, à vos mesures</h1>
            <p className="mt-2 text-base text-ink-soft text-pretty">{model.tagline}</p>
            <p className="mt-4 text-2xl font-semibold" aria-live="polite">
              {formatPrice(model.price(values))}
              <span className="ml-2 text-sm font-normal text-muted">estimation indicative</span>
            </p>
          </header>

          {orgId && <AssistantPanel orgId={orgId} model={model} values={values} finish={finish} configKey={query} onApply={(nextValues, nextFinish) => setConfig({ values: normalizeValues(model, nextValues), finish: nextFinish })} />}

          <section aria-label="Réglages" className="flex flex-col gap-5 rounded-card border border-line bg-surface p-5">
            {model.params.map((param) => {
              const range = model.range(param.key, values);
              const value = values[param.key] ?? 0;
              if (param.kind === 'length') return <LengthControl key={param.key} param={param} value={value} min={range.min} max={range.max} onChange={(next) => update({ [param.key]: next })} />;
              if (param.kind === 'count') return <CountControl key={param.key} param={param} value={value} min={range.min} max={range.max} onChange={(next) => update({ [param.key]: next })} />;
              return <ToggleControl key={param.key} param={param} value={value === 1} available={range.max === 1} onChange={(next) => update({ [param.key]: next ? 1 : 0 })} />;
            })}
            {notes.length > 0 && (
              <ul className="flex flex-col gap-1 border-t border-line pt-4 text-xs text-ink-soft" aria-live="polite">
                {notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            )}
          </section>

          <FinishPicker finishes={model.finishes} selected={finish} onSelect={(next) => setConfig((current) => ({ ...current, finish: next }))} />

          <div className="flex flex-col gap-2.5">
            <ButtonLink to={arPath} size="lg" block>
              <ScanLine size={20} aria-hidden />
              Tester dans ma pièce (AR)
            </ButtonLink>
            <Button variant="secondary" size="lg" block disabled={saving} onClick={saveOnly}>
              <BookmarkPlus size={18} aria-hidden />
              Enregistrer dans mes créations
            </Button>
            <p role="status" className="text-sm font-medium empty:hidden">
              {saved === 'done' ? (
                <>
                  Enregistrée dans vos créations.{' '}
                  <Link to={CREATIONS_PATH} className="underline underline-offset-4">
                    Voir mes créations
                  </Link>
                </>
              ) : saved === 'failed' ? (
                'L’enregistrement a échoué. Réessayez.'
              ) : null}
            </p>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <Button variant="secondary" size="lg" block disabled={saving} onClick={openInStudio}>
                <PencilRuler size={18} aria-hidden />
                {saving ? 'Ouverture…' : 'Retoucher dans le Studio'}
              </Button>
              <ButtonLink to={`/debit?modele=${model.id}&${query}`} variant="secondary" size="lg" block>
                <Scissors size={18} aria-hidden />
                Fiche de débit
              </ButtonLink>
            </div>
          </div>

          {orgId && <RenderPanel orgId={orgId} label={`${model.name} sur-mesure`} build={() => model.build(values, finish.materials)} />}

          <FitVerdictCard size={size} name={`${model.name} sur-mesure`} onAdjust={adjustToSpace} />

          {desktop && <PhoneHandoff arPath={arPath} productName={`${model.name} sur-mesure`} />}
        </div>
      </div>
    </div>
  );
}

/* ── Commandes ────────────────────────────────────────────────────────────────────────── */

interface ControlProps<P> {
  param: P;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}

/** Cote : curseur pour explorer, champ pour saisir la valeur exacte au demi-centimètre. */
function LengthControl({ param, value, min, max, onChange }: ControlProps<LengthParam>) {
  const id = useId();
  return (
    <div>
      <div className="flex items-end justify-between gap-3">
        <label htmlFor={id} className="pb-2.5 text-sm font-semibold">
          {param.label}
        </label>
        <NumberField label={`${param.label} exacte`} value={value} unit="cm" min={min} max={max} step={param.step} onCommit={onChange} className="w-28 [&>label]:sr-only" />
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={param.step}
        value={value}
        onChange={(event) => onChange(event.target.valueAsNumber)}
        className="mt-1 h-8 w-full accent-brand"
      />
      <div className="flex justify-between text-[0.6875rem] text-muted" aria-hidden>
        <span>{min} cm</span>
        <span>{max} cm</span>
      </div>
    </div>
  );
}

function CountControl({ param, value, min, max, onChange }: ControlProps<CountParam>) {
  const step = (delta: number) => onChange(Math.min(max, Math.max(min, value + delta)));
  const button = 'grid size-11 place-items-center rounded-full border border-line-strong bg-surface text-ink hover:bg-sunken/60 disabled:opacity-35';
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-sm font-semibold">{param.label}</p>
        <p className="text-xs text-muted">
          {min === max ? `Imposé par les cotes : ${min}` : `De ${min} à ${max} à ces cotes`}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2" role="group" aria-label={param.label}>
        <button type="button" aria-label={`Moins : ${param.label}`} disabled={value <= min} onClick={() => step(-1)} className={button}>
          <Minus size={17} aria-hidden />
        </button>
        <output className="w-7 text-center text-xl font-semibold tabular-nums" aria-live="polite">
          {value}
        </output>
        <button type="button" aria-label={`Plus : ${param.label}`} disabled={value >= max} onClick={() => step(1)} className={button}>
          <Plus size={17} aria-hidden />
        </button>
      </div>
    </div>
  );
}

function ToggleControl({ param, value, available, onChange }: { param: ToggleParam; value: boolean; available: boolean; onChange: (value: boolean) => void }) {
  const id = useId();
  return (
    <div className={cn('flex items-center gap-3', !available && 'opacity-50')}>
      <div className="min-w-0 flex-1">
        <p id={id} className="text-sm font-semibold">
          {param.label}
        </p>
        {param.hint && <p className="text-xs text-muted">{available ? param.hint : 'Indisponible à cette hauteur'}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={value}
        aria-labelledby={id}
        disabled={!available}
        onClick={() => onChange(!value)}
        className={cn('flex h-8 w-14 shrink-0 items-center rounded-full p-0.5 transition-colors', value ? 'justify-end bg-brand' : 'justify-start bg-line-strong')}
      >
        <span className="size-7 rounded-full bg-white shadow-sm" />
      </button>
    </div>
  );
}

function FinishPicker({ finishes, selected, onSelect }: { finishes: readonly Finish[]; selected: Finish; onSelect: (finish: Finish) => void }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="mb-3 flex items-baseline justify-between text-sm font-semibold">
        Finition
        <span className="font-normal text-ink-soft">{selected.label}</span>
      </h2>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-labelledby={id}>
        {finishes.map((option) => {
          const active = option.id === selected.id;
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onSelect(option)}
              className={cn(
                'flex min-h-13 items-center gap-3 rounded-2xl border px-3.5 text-left text-sm font-medium transition-colors',
                active ? 'border-brand bg-brand-soft text-ink ring-1 ring-brand' : 'border-line bg-surface text-ink-soft hover:border-line-strong',
              )}
            >
              <FinishSwatch finish={option} size={26} />
              <span className="flex-1 leading-tight">{option.label}</span>
              {active && <Check size={16} className="text-brand" aria-hidden />}
            </button>
          );
        })}
      </div>
    </section>
  );
}

/* ── Choix du modèle ──────────────────────────────────────────────────────────────────── */

function ModelPicker() {
  return (
    <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-10 sm:px-6 lg:px-8 lg:pt-10">
      <header className="mb-8 max-w-2xl">
        <p className="mb-2 text-sm font-semibold text-brand">Modèles réglables</p>
        <h1 className="text-3xl leading-[1.1] font-semibold tracking-tight text-balance sm:text-4xl">Le meuble du catalogue, à vos cotes exactes.</h1>
        <p className="mt-3 text-base text-ink-soft text-pretty">
          Réglez la largeur, la hauteur, le nombre de travées et de tablettes : la 3D suit chaque réglage, le modèle applique seul les règles de
          fabrication, et vous repartez avec l’essai en AR et la fiche de débit.
        </p>
      </header>
      <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
        {PARAMETRIC_MODELS.map((model) => (
          <li key={model.id} className="contents">
            <ModelCard model={model} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function describeRanges(model: ParametricModel, values: ParamValues): string {
  return model.params
    .filter((param): param is LengthParam => param.kind === 'length')
    .slice(0, 2)
    .map((param) => {
      const range = model.range(param.key, values);
      return `${param.label.toLowerCase()} ${range.min} à ${range.max} cm`;
    })
    .join(' · ');
}

function ModelCard({ model }: { model: ParametricModel }) {
  const [thumbnail, setThumbnail] = useState<string | null>(null);
  const values = useMemo(() => defaultValues(model), [model]);

  useEffect(() => {
    let cancelled = false;
    getThumbnail(`modele:${model.id}`, () => model.build(values, model.finishes[0].materials)).then(
      (url) => !cancelled && setThumbnail(url),
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [model, values]);

  return (
    <Link
      to={`/sur-mesure/${model.id}`}
      className="group flex flex-col overflow-hidden rounded-card border border-line bg-surface shadow-card transition duration-200 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-float"
    >
      <div className="relative aspect-4/3 bg-linear-to-b from-sunken/40 to-sunken">
        {thumbnail ? (
          <img src={thumbnail} alt={`${model.kind} ${model.name} — rendu 3D`} className="size-full object-contain transition duration-300 group-hover:scale-[1.03]" draggable={false} />
        ) : (
          <div className="size-full animate-pulse bg-sunken" aria-hidden />
        )}
        <span className="absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-brand px-2.5 py-1 text-xs font-semibold text-white">
          <SlidersHorizontal size={12} aria-hidden />
          Réglable
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div>
          <p className="text-xs font-medium text-muted">
            {model.maker} · {model.kind}
          </p>
          <h2 className="text-lg leading-tight font-semibold tracking-tight">{model.name}</h2>
        </div>
        <p className="text-sm text-ink-soft text-pretty">{model.tagline}</p>
        <p className="mt-auto pt-1 text-xs font-semibold text-muted">{describeRanges(model, values)}</p>
      </div>
    </Link>
  );
}
