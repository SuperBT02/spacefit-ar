import { Check, DoorOpen, Maximize2, RotateCcw, TriangleAlert, X } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { computeFitVerdict, type FitStatus, type FitVerdict } from '@spacefit/core/fit';
import { toCm, type Dimensions } from '@spacefit/core/units';
import { cn } from '@/lib/cn';
import { hasSpace, toFitDoor, toFitSpace, useFitStore, type SpaceCm } from '@/stores/fitStore';
import { describeVerdict } from './fitMessages';

interface FitVerdictCardProps {
  /** Hors-tout de l'objet évalué (m). */
  size: Dimensions;
  name: string;
  /** Modèle réglable : propose d'ajuster le meuble à l'emplacement saisi. */
  onAdjust?: (space: SpaceCm) => void;
}

const STATUS_STYLES: Record<FitStatus, { box: string; badge: string; text: string }> = {
  ok: { box: 'bg-brand-soft', badge: 'bg-brand text-white', text: 'text-brand' },
  tight: { box: 'bg-accent-soft', badge: 'bg-accent text-white', text: 'text-accent' },
  no: { box: 'bg-accent-soft', badge: 'bg-accent text-white', text: 'text-accent' },
};

function StatusIcon({ status, size }: { status: FitStatus; size: number }) {
  if (status === 'ok') return <Check size={size} strokeWidth={3} aria-hidden />;
  if (status === 'tight') return <TriangleAlert size={size} strokeWidth={2.5} aria-hidden />;
  return <X size={size} strokeWidth={3} aria-hidden />;
}

/**
 * Verdict « Ça rentre » : on saisit la place disponible et la porte à franchir, la réponse
 * tombe aussitôt — sans caméra ni AR, donc sur n'importe quel appareil. L'emplacement est
 * mémorisé : il sert à tous les meubles consultés ensuite.
 */
export function FitVerdictCard({ size, name, onAdjust }: FitVerdictCardProps) {
  const space = useFitStore((state) => state.space);
  const door = useFitStore((state) => state.door);
  const { setSpace, setDoor, reset } = useFitStore.getState();
  const titleId = useId();
  const [doorOpen, setDoorOpen] = useState(door.width !== null || door.height !== null);

  const verdict = useMemo(() => computeFitVerdict(size, toFitSpace(space), toFitDoor(door)), [size, space, door]);
  const summary = useMemo(() => describeVerdict(verdict), [verdict]);
  const filled = hasSpace(space) || door.width !== null || door.height !== null;

  return (
    <section aria-labelledby={titleId} className="rounded-card border border-line bg-surface p-5">
      <div className="mb-1 flex items-center justify-between gap-3">
        <h2 id={titleId} className="text-sm font-semibold">
          Ça rentre chez vous ?
        </h2>
        {filled && (
          <button type="button" onClick={reset} className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold text-muted hover:bg-sunken hover:text-ink">
            <RotateCcw size={13} aria-hidden />
            Effacer
          </button>
        )}
      </div>
      <p className="mb-3 text-xs text-muted">Indiquez la place dont vous disposez, en centimètres. Elle est retenue pour tous les meubles.</p>

      <div className="grid grid-cols-3 gap-2">
        <LengthInput label="Largeur" value={space.width} onChange={(width) => setSpace({ width })} />
        <LengthInput label="Profondeur" value={space.depth} onChange={(depth) => setSpace({ depth })} />
        <LengthInput label="Hauteur" value={space.height} onChange={(height) => setSpace({ height })} />
      </div>

      {doorOpen ? (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <LengthInput label="Largeur de la porte" value={door.width} onChange={(width) => setDoor({ width })} />
          <LengthInput label="Hauteur de la porte" value={door.height} onChange={(height) => setDoor({ height })} />
        </div>
      ) : (
        <button type="button" onClick={() => setDoorOpen(true)} className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-full border border-line-strong px-4 text-xs font-semibold hover:bg-sunken/60">
          <DoorOpen size={15} aria-hidden />
          Vérifier aussi le passage de la porte
        </button>
      )}

      {/* La réponse est annoncée aux lecteurs d'écran à chaque changement de cote. */}
      <div aria-live="polite" className="mt-4">
        {summary && verdict.status ? (
          <>
            <div className={cn('flex items-center gap-3 rounded-2xl p-3.5', STATUS_STYLES[verdict.status].box)}>
              <span className={cn('grid size-11 shrink-0 place-items-center rounded-full', STATUS_STYLES[verdict.status].badge)}>
                <StatusIcon status={verdict.status} size={22} />
              </span>
              <div className="min-w-0">
                <p className={cn('text-xl leading-tight font-semibold tracking-tight', STATUS_STYLES[verdict.status].text)}>{summary.headline}</p>
                <p className="mt-0.5 text-xs text-ink-soft text-pretty">{summary.summary}</p>
              </div>
            </div>

            {verdict.placement && <FloorPlan verdict={verdict} space={space} name={name} />}

            <ul className="mt-3 flex flex-col gap-2.5">
              {summary.lines.map((line) => (
                <li key={line.id} className="flex items-start gap-2.5">
                  <span className={cn('mt-0.5 grid size-5 shrink-0 place-items-center rounded-full', STATUS_STYLES[line.status].badge)}>
                    <StatusIcon status={line.status} size={12} />
                  </span>
                  <p className="text-sm leading-snug">
                    <span className="font-semibold">{line.title}</span>
                    <span className="block text-xs text-ink-soft">{line.detail}</span>
                  </p>
                </li>
              ))}
            </ul>
            {verdict.door && <p className="mt-2.5 text-[0.6875rem] text-muted">Les virages de couloir et d’escalier ne sont pas pris en compte.</p>}
          </>
        ) : (
          <p className="rounded-2xl bg-sunken/70 px-3.5 py-3 text-xs text-ink-soft">
            Saisissez au moins une cote : vous saurez tout de suite si « {name} » tient, avec quelle marge, et s’il passe la porte.
          </p>
        )}
      </div>

      {onAdjust && space.width !== null && (
        <button
          type="button"
          onClick={() => onAdjust(space)}
          className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-ink px-4 text-sm font-semibold text-white hover:bg-ink/85"
        >
          <Maximize2 size={15} aria-hidden />
          Ajuster le meuble à mon emplacement
        </button>
      )}
    </section>
  );
}

/* ── Saisie d'une cote facultative ────────────────────────────────────────────────────── */

function LengthInput({ label, value, onChange }: { label: string; value: number | null; onChange: (value: number | null) => void }) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? (value === null ? '' : String(value).replace('.', ','));

  const commit = (raw: string) => {
    setDraft(null);
    const text = raw.replace(',', '.').replace(/\s/g, '');
    if (text === '') return onChange(null);
    const parsed = Number(text);
    // Entre 1 cm et 20 m : au-delà, c'est une faute de frappe.
    if (Number.isFinite(parsed) && parsed > 0) onChange(Math.min(2000, Math.round(parsed * 10) / 10));
  };

  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1 block truncate text-[0.6875rem] font-semibold text-muted">
        {label}
      </label>
      <div className="flex h-11 items-center gap-1 rounded-xl border border-line bg-surface px-2.5 focus-within:border-brand">
        <input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder="—"
          value={shown}
          onChange={(event) => {
            setDraft(event.target.value);
            // Le verdict suit la frappe : inutile de valider pour voir la réponse.
            const parsed = Number(event.target.value.replace(',', '.'));
            if (event.target.value.trim() === '') onChange(null);
            else if (Number.isFinite(parsed) && parsed > 0) onChange(Math.min(2000, parsed));
          }}
          onBlur={(event) => draft !== null && commit(event.currentTarget.value)}
          onKeyDown={(event) => event.key === 'Enter' && commit(event.currentTarget.value)}
          className="w-full min-w-0 bg-transparent text-sm font-semibold text-ink outline-none placeholder:font-normal placeholder:text-muted"
        />
        <span className="text-[0.6875rem] text-muted">cm</span>
      </div>
    </div>
  );
}

/* ── Plan vu de dessus ────────────────────────────────────────────────────────────────── */

const PLAN_WIDTH = 320;
const PLAN_HEIGHT = 150;
const PLAN_PADDING = 22;

/** L'emplacement (pointillés) et le meuble posé contre le mur du fond, à l'échelle. */
function FloorPlan({ verdict, space, name }: { verdict: FitVerdict; space: SpaceCm; name: string }) {
  const placement = verdict.placement;
  if (!placement) return null;
  const objectWidth = toCm(placement.footprint.width);
  const objectDepth = toCm(placement.footprint.depth);
  // Une cote non renseignée ne limite rien : on dessine l'emplacement un peu plus grand que l'objet.
  const spaceWidth = space.width ?? objectWidth * 1.25;
  const spaceDepth = space.depth ?? objectDepth * 1.35;
  const extentWidth = Math.max(spaceWidth, objectWidth);
  const extentDepth = Math.max(spaceDepth, objectDepth);
  const scale = Math.min((PLAN_WIDTH - 2 * PLAN_PADDING) / extentWidth, (PLAN_HEIGHT - 2 * PLAN_PADDING) / extentDepth);
  const centerX = PLAN_WIDTH / 2;
  const top = (PLAN_HEIGHT - extentDepth * scale) / 2;
  const fits = placement.status !== 'no';

  return (
    <svg
      viewBox={`0 0 ${PLAN_WIDTH} ${PLAN_HEIGHT}`}
      role="img"
      aria-label={`Plan vu de dessus : ${name}, ${Math.round(objectWidth)} par ${Math.round(objectDepth)} centimètres, dans un emplacement de ${Math.round(spaceWidth)} par ${Math.round(spaceDepth)} centimètres`}
      className="mt-3 w-full rounded-2xl bg-sunken/60"
    >
      {/* Mur du fond. */}
      <line x1={centerX - (spaceWidth * scale) / 2 - 8} y1={top} x2={centerX + (spaceWidth * scale) / 2 + 8} y2={top} className="stroke-ink-soft" strokeWidth={3} strokeLinecap="round" />
      <rect
        x={centerX - (spaceWidth * scale) / 2}
        y={top}
        width={spaceWidth * scale}
        height={spaceDepth * scale}
        className="fill-surface stroke-brand"
        strokeWidth={1.5}
        strokeDasharray="6 4"
      />
      <rect
        x={centerX - (objectWidth * scale) / 2}
        y={top}
        width={objectWidth * scale}
        height={objectDepth * scale}
        rx={4}
        className={fits ? 'fill-brand/25 stroke-brand' : 'fill-accent/25 stroke-accent'}
        strokeWidth={1.5}
      />
      <text x={centerX} y={top + (objectDepth * scale) / 2 + 4} textAnchor="middle" className="fill-ink text-[11px] font-semibold">
        {Math.round(objectWidth * 10) / 10} × {Math.round(objectDepth * 10) / 10}
      </text>
      <text x={centerX} y={PLAN_HEIGHT - 6} textAnchor="middle" className="fill-muted text-[10px] font-semibold">
        {space.width !== null ? `emplacement ${space.width} cm de large` : 'largeur de l’emplacement non renseignée'}
        {placement.rotated ? ' · meuble tourné d’un quart de tour' : ''}
      </text>
    </svg>
  );
}
