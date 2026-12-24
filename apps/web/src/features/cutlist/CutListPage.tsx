import { ArrowLeft, FileSpreadsheet, LoaderCircle, PencilRuler, Printer, Scissors, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  computeCutList,
  cutListToCsv,
  describeSection,
  PART_KIND_LABELS,
  PART_NOTE_LABELS,
  planSheets,
  STANDARD_SHEET,
  type CutList,
  type CutPart,
  type SheetPlan,
} from '@spacefit/core/cutlist';
import { InvalidShareLinkError } from '@spacefit/core/scene';
import { formatDimensions, formatLength, formatValue, toMm, type DisplayUnit } from '@spacefit/core/units';
import { CreationNotFoundError, resolveSubject, type ArSubject } from '@/features/ar/subject';
import { downloadBlob, slugify } from '@/lib/download';
import { usePrefsStore } from '@/stores/prefsStore';
import { Button, ButtonLink } from '@/ui';

const areaFormat = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const percentFormat = new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: 0 });

type LoadState = { status: 'loading' } | { status: 'ready'; subject: ArSubject } | { status: 'empty' } | { status: 'error'; message: string };

/**
 * Fiche de débit : ce qu'il faut faire couper pour fabriquer l'objet — pièces, cotes,
 * matières, plan de découpe sur plaques standard. S'exporte en CSV et s'imprime (ou
 * s'enregistre en PDF) depuis le navigateur.
 */
export function CutListPage() {
  const [params] = useSearchParams();
  const unit = usePrefsStore((state) => state.unit);
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const request = params.toString();

  useEffect(() => {
    let cancelled = false;
    const query = new URLSearchParams(request);
    if (!['doc', 'creation', 'modele', 'produit'].some((key) => query.has(key))) {
      setState({ status: 'empty' });
      return;
    }
    setState({ status: 'loading' });
    resolveSubject(query).then(
      (subject) => !cancelled && setState({ status: 'ready', subject }),
      (error: unknown) => {
        if (cancelled) return;
        const message =
          error instanceof CreationNotFoundError
            ? 'Cette création n’est pas enregistrée sur cet appareil.'
            : error instanceof InvalidShareLinkError
              ? error.message
              : 'L’objet demandé n’a pas pu être chargé.';
        setState({ status: 'error', message });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [request]);

  if (state.status === 'loading') {
    return (
      <div className="grid h-[60dvh] place-items-center" role="status" aria-label="Préparation de la fiche de débit">
        <LoaderCircle size={28} className="animate-spin text-brand" aria-hidden />
      </div>
    );
  }
  if (state.status !== 'ready') {
    return (
      <div className="mx-auto max-w-md px-6 py-20 text-center">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-brand-soft text-brand">
          <Scissors size={26} aria-hidden />
        </span>
        <h1 className="mt-5 text-2xl font-extrabold tracking-tight">Fiche de débit</h1>
        <p className="mt-2 text-sm text-ink-soft text-pretty" role={state.status === 'error' ? 'alert' : undefined}>
          {state.status === 'error'
            ? state.message
            : 'Ouvrez une création ou un modèle réglable, puis choisissez « Fiche de débit » : vous obtiendrez la liste des pièces à faire couper.'}
        </p>
        <div className="mt-6 flex flex-col gap-2.5">
          <ButtonLink to="/creations">Mes créations</ButtonLink>
          <ButtonLink to="/sur-mesure" variant="secondary">
            Modèles réglables
          </ButtonLink>
        </div>
      </div>
    );
  }
  return <CutListSheet subject={state.subject} unit={unit} />;
}

function CutListSheet({ subject, unit }: { subject: ArSubject; unit: DisplayUnit }) {
  const list = useMemo(() => computeCutList(subject.doc), [subject.doc]);
  const plans = useMemo(() => planSheets(list), [list]);
  const [image, setImage] = useState<string | null>(null);

  // Rendu 3D coté, généré une fois : il accompagne la fiche à l'écran et sur le papier.
  useEffect(() => {
    let cancelled = false;
    import('@/three/thumbnails')
      .then(({ renderDocumentCanvas }) => {
        const canvas = renderDocumentCanvas(subject.doc, { width: 720, height: 600, dimensions: true, unit, azimuth: 32, elevation: 16 });
        if (!cancelled) setImage(canvas.toDataURL('image/png'));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [subject.doc, unit]);

  const sheetCount = plans.reduce((total, plan) => total + plan.sheets.length, 0);
  const notes = [...new Set(list.parts.flatMap((part) => part.notes))];
  const hasBlocks = list.parts.some((part) => part.kind === 'block');

  const exportCsv = () => {
    downloadBlob(new Blob([cutListToCsv(list, unit)], { type: 'text/csv;charset=utf-8' }), `fiche-de-debit-${slugify(subject.name)}.csv`);
  };

  return (
    <div className="mx-auto w-full max-w-7xl px-4 pt-4 pb-10 sm:px-6 lg:px-8 lg:pt-8 print:max-w-none print:p-0">
      <Link to="/creations" className="mb-4 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-ink-soft hover:text-ink print:hidden">
        <ArrowLeft size={16} aria-hidden />
        Mes créations
      </Link>

      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-brand">Fabrication · {subject.caption}</p>
          <h1 className="mt-1 text-3xl font-extrabold tracking-tight sm:text-4xl">Fiche de débit</h1>
          <p className="mt-1 text-lg text-ink-soft">
            {subject.name} <span className="text-muted">· {formatDimensions(subject.size, unit)}</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          <Button variant="secondary" onClick={exportCsv} disabled={list.parts.length === 0}>
            <FileSpreadsheet size={17} aria-hidden />
            Exporter en CSV
          </Button>
          <Button onClick={() => window.print()} disabled={list.parts.length === 0}>
            <Printer size={17} aria-hidden />
            Imprimer / PDF
          </Button>
        </div>
      </header>

      {list.parts.length === 0 ? (
        <p className="rounded-card border border-dashed border-line-strong bg-surface/60 px-6 py-14 text-center text-sm text-ink-soft">
          Cette création ne contient encore aucune pièce visible.
        </p>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[20rem_minmax(0,1fr)] print:grid-cols-[14rem_minmax(0,1fr)]">
          <aside className="flex flex-col gap-4">
            <div className="grid aspect-6/5 place-items-center overflow-hidden rounded-card border border-line bg-linear-to-b from-surface to-sunken">
              {image ? (
                <img src={image} alt={`Rendu 3D coté de ${subject.name}`} className="size-full object-contain" />
              ) : (
                <LoaderCircle size={22} className="animate-spin text-muted" aria-hidden />
              )}
            </div>
            <dl className="grid grid-cols-2 gap-2">
              <Stat label="pièces à débiter" value={String(list.pieceCount)} />
              <Stat label="de panneau, net" value={`${areaFormat.format(list.boardArea)} m²`} />
              <Stat label={sheetCount > 1 ? 'plaques 250 × 122' : 'plaque 250 × 122'} value={String(sheetCount)} />
              <Stat label="de chant, au plus" value={`${areaFormat.format(list.edgeLength)} m`} />
            </dl>
            <p className="text-xs text-muted">
              Cotes finies, sans le trait de scie. La longueur de chant suppose que tous les bords des panneaux sont plaqués.
            </p>
          </aside>

          <div className="flex min-w-0 flex-col gap-6">
            <PartsTable list={list} unit={unit} />

            {notes.length > 0 && (
              <ul className="flex flex-col gap-1.5 rounded-card bg-accent-soft px-4 py-3 text-xs text-ink">
                {notes.map((note) => (
                  <li key={note} className="flex items-start gap-2">
                    <TriangleAlert size={14} className="mt-0.5 shrink-0 text-accent" aria-hidden />
                    <span>
                      <strong>{PART_NOTE_LABELS[note].split(' : ')[0]}.</strong> La pièce est listée à la boîte qui l’englobe ; la forme exacte reste à
                      reporter depuis le plan du Studio.
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {hasBlocks && (
              <p className="rounded-card bg-sunken/70 px-4 py-3 text-xs text-ink-soft">
                Les « blocs » sont des volumes pleins (assise, caisson non détaillé). Dans le Studio, l’outil « Vider » transforme un bloc en
                caisson : la fiche le débite alors en panneaux.
              </p>
            )}

            {plans.length > 0 && (
              <section aria-labelledby="sheets-title" className="break-inside-avoid">
                <h2 id="sheets-title" className="text-lg font-extrabold tracking-tight">
                  Plan de découpe
                </h2>
                <p className="mb-3 text-xs text-muted">
                  Plaques de {formatValue(STANDARD_SHEET.length, 'cm')} × {formatValue(STANDARD_SHEET.width, 'cm')} cm, trait de scie de{' '}
                  {toMm(STANDARD_SHEET.kerf)} mm, fil du bois dans la longueur de la plaque.
                </p>
                <div className="flex flex-col gap-5">
                  {plans.map((plan) => (
                    <SheetPlanView key={`${plan.materialKey}|${plan.thickness}`} plan={plan} />
                  ))}
                </div>
              </section>
            )}

            <div className="flex flex-wrap gap-2 print:hidden">
              <ButtonLink to="/studio" variant="secondary">
                <PencilRuler size={16} aria-hidden />
                Retour au Studio
              </ButtonLink>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-sunken/70 px-3 py-2.5">
      <dd className="text-lg leading-tight font-extrabold tracking-tight">{value}</dd>
      <dt className="text-xs text-muted">{label}</dt>
    </div>
  );
}

function sectionLabel(part: CutPart, unit: DisplayUnit): string {
  const value = formatValue(part.width, unit);
  if (describeSection(part) === 'width') return value;
  return part.kind === 'tube' ? `□/Ø ${value}` : `Ø ${value}`;
}

function PartsTable({ list, unit }: { list: CutList; unit: DisplayUnit }) {
  const head = 'px-3 py-2.5 text-[0.6875rem] font-extrabold tracking-wide text-muted uppercase';
  const cell = 'border-t border-line px-3 py-3 text-sm tabular-nums';
  return (
    <div className="overflow-x-auto rounded-card border border-line bg-surface">
      <table className="w-full min-w-[38rem] border-collapse">
        <caption className="sr-only">Liste des pièces à débiter, cotes en {unit}</caption>
        <thead>
          <tr>
            <th scope="col" className={`${head} text-left`}>Rep.</th>
            <th scope="col" className={`${head} text-left`}>Pièce</th>
            <th scope="col" className={`${head} text-right`}>Qté</th>
            <th scope="col" className={`${head} text-right`}>Longueur</th>
            <th scope="col" className={`${head} text-right`}>Largeur</th>
            <th scope="col" className={`${head} text-right`}>Ép.</th>
            <th scope="col" className={`${head} text-left`}>Matière</th>
          </tr>
        </thead>
        <tbody>
          {list.parts.map((part) => (
            <tr key={part.ref}>
              <td className={cell}>
                <span className="inline-grid size-7 place-items-center rounded-lg bg-brand-soft text-xs font-extrabold text-brand">{part.ref}</span>
              </td>
              <th scope="row" className={`${cell} text-left font-bold`}>
                {part.name}
                <span className="block text-xs font-normal text-muted">
                  {PART_KIND_LABELS[part.kind]}
                  {part.notes.length > 0 && <span className="font-semibold text-accent"> · {part.notes.map((note) => PART_NOTE_LABELS[note].split(' : ')[0]).join(', ')}</span>}
                </span>
              </th>
              <td className={`${cell} text-right font-extrabold`}>{part.quantity}</td>
              <td className={`${cell} text-right`}>{formatValue(part.length, unit)}</td>
              <td className={`${cell} text-right`}>{sectionLabel(part, unit)}</td>
              <td className={`${cell} text-right`}>{part.thickness === null ? '—' : formatValue(part.thickness, unit)}</td>
              <td className={cell}>
                <span className="inline-flex items-center gap-2">
                  <span aria-hidden className="size-3.5 shrink-0 rounded-full ring-1 ring-ink/15" style={{ background: part.materialColor }} />
                  {part.materialLabel}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="border-t border-line px-3 py-2 text-xs text-muted">Cotes en {unit === 'cm' ? 'centimètres' : 'millimètres'}.</p>
    </div>
  );
}

/** Une matière, une épaisseur : ses plaques, dessinées à l'échelle. */
function SheetPlanView({ plan }: { plan: SheetPlan }) {
  const lengthMm = toMm(STANDARD_SHEET.length);
  const widthMm = toMm(STANDARD_SHEET.width);
  return (
    <div className="break-inside-avoid">
      <h3 className="flex flex-wrap items-center gap-2 text-sm font-bold">
        <span aria-hidden className="size-3.5 rounded-full ring-1 ring-ink/15" style={{ background: plan.materialColor }} />
        {plan.materialLabel} · {formatLength(plan.thickness, 'mm')}
        <span className="font-normal text-muted">
          {plan.sheets.length} {plan.sheets.length > 1 ? 'plaques' : 'plaque'}
        </span>
      </h3>
      {plan.oversize.length > 0 && (
        <p className="mt-1 text-xs font-semibold text-accent">
          {plan.oversize.length > 1 ? 'Les pièces' : 'La pièce'} {plan.oversize.join(', ')} {plan.oversize.length > 1 ? 'dépassent' : 'dépasse'} le format
          de la plaque : à prévoir en deux morceaux ou dans un format plus grand.
        </p>
      )}
      <ol className="mt-2 grid gap-3 sm:grid-cols-2 print:grid-cols-2">
        {plan.sheets.map((sheet, index) => (
          <li key={index}>
            <svg
              viewBox={`-10 -10 ${lengthMm + 20} ${widthMm + 20}`}
              role="img"
              aria-label={`Plaque ${index + 1} : ${sheet.placements.length} pièces, remplie à ${percentFormat.format(sheet.fill)}`}
              className="w-full rounded-xl border border-line bg-surface"
            >
              <rect x={0} y={0} width={lengthMm} height={widthMm} className="fill-sunken/60 stroke-line-strong" strokeWidth={6} />
              {sheet.placements.map((item, key) => {
                const w = toMm(item.length);
                const h = toMm(item.width);
                const x = toMm(item.x);
                const y = toMm(item.y);
                return (
                  <g key={key}>
                    <rect x={x} y={y} width={w} height={h} fill={plan.materialColor} fillOpacity={0.55} className="stroke-ink-soft" strokeWidth={5} />
                    <text
                      x={x + w / 2}
                      y={y + h / 2}
                      textAnchor="middle"
                      dominantBaseline="central"
                      className="fill-ink font-extrabold"
                      fontSize={Math.max(34, Math.min(110, Math.min(w, h) * 0.42))}
                    >
                      {item.ref}
                    </text>
                  </g>
                );
              })}
            </svg>
            <p className="mt-1 text-xs text-muted">
              Plaque {index + 1} · remplie à {percentFormat.format(sheet.fill)}
            </p>
          </li>
        ))}
      </ol>
    </div>
  );
}
