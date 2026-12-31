import { CONVERSION_TOLERANCE_M, type Asset, type DerivativeKind } from '@spacefit/contracts';
import { Check, Download, FolderKanban, Lock, ScanLine } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { formatDimensions } from '@spacefit/core/units';
import { ProductViewer } from '@/features/catalog/components/ProductViewer';
import { longDate, shortHash } from '@/features/projects/format';
import { errorCode } from '@/features/projects/useProject';
import { usePrefsStore } from '@/stores/prefsStore';
import { getAssetFile } from '../api';
import { deviationValue, formatBytes, formatDeviation, formatMm, formatSeconds } from '../format';
import { ASSET_TEXT as T, assetError, IGNORED_LABEL, NOTE_LABEL } from '../messages';
import { AssetAssistantPanel } from '@/features/assistant/AssetAssistantPanel';
import { useAssetCreation } from '../useAssetCreation';
import { PartMaterials } from './PartMaterials';
import { ProjectPicker } from './ProjectPicker';

const OUTPUT_ORDER: readonly DerivativeKind[] = ['web', 'mobile', 'usdz'];
const AXES = [
  ['width', T.width],
  ['depth', T.depth],
  ['height', T.height],
] as const;

function Stat({ label, value, unit, note, delay, children }: { label: string; value: string; unit: string; note: string; delay: number; children?: ReactNode }) {
  return (
    <article className="sf-card sf-rise flex min-w-0 flex-col gap-2 rounded-3xl px-4 py-3.5 lg:px-5 lg:py-4.5" style={{ animationDelay: `${delay}s` }}>
      <span className="text-[0.6875rem] font-semibold tracking-wider text-[var(--sf-muted)] uppercase lg:text-xs">{label}</span>
      <span className="flex items-baseline gap-1.5">
        <span className="text-[1.75rem] leading-none font-extrabold tracking-[-0.05em] tabular-nums lg:text-[2.875rem]">{value}</span>
        <span className="text-xs font-semibold text-[var(--sf-soft)] lg:text-base">{unit}</span>
      </span>
      {children}
      <span className="text-xs leading-snug text-[var(--sf-soft)] lg:text-[0.8125rem]">{note}</span>
    </article>
  );
}

interface ReportViewProps {
  orgId: string;
  asset: Asset;
}

/** Rapport de fidélité d'un fichier converti (EF-22), matières par pièce (EF-23) et original conservé (EF-24). */
export function ReportView({ orgId, asset }: ReportViewProps) {
  const unit = usePrefsStore((state) => state.unit);
  const { doc, setPartMaterial, flush } = useAssetCreation(orgId, asset);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const report = asset.report;
  if (!report || !asset.dimensions || report.maxDeviationM === undefined) return null;

  const tolerance = report.toleranceM ?? CONVERSION_TOLERANCE_M;
  const ignored = report.ignored ?? [];
  const ignoredCount = ignored.reduce((sum, item) => sum + item.count, 0);
  const notes = (report.notes ?? []).flatMap((note) => (NOTE_LABEL[note] ? [NOTE_LABEL[note]] : []));
  const outputs = OUTPUT_ORDER.flatMap((kind) => asset.derivatives.filter((derivative) => derivative.kind === kind));

  const downloadOriginal = async (): Promise<void> => {
    setError(null);
    try {
      // Lien signé de courte durée, demandé au moment du clic.
      window.location.assign((await getAssetFile(orgId, asset.id, 'original')).url);
    } catch (cause) {
      setError(assetError(errorCode(cause)));
    }
  };

  const gauge = (
    <span className="flex flex-col gap-1">
      <span aria-hidden className="block h-1.5 overflow-hidden rounded-full bg-black/12">
        <span className="block h-full rounded-full bg-[var(--sf-ink)]" style={{ width: `${Math.min(100, (report.maxDeviationM / tolerance) * 100)}%` }} />
      </span>
      <span className="flex justify-between text-xs text-[var(--sf-soft)]">
        <span>0</span>
        <span>{T.tolerance(formatDeviation(tolerance))}</span>
      </span>
    </span>
  );

  return (
    <>
      <div className="-mt-2 flex flex-wrap items-end justify-between gap-5">
        <div className="flex min-w-0 flex-col gap-3">
          <h1 className="sf-display text-[2.375rem] lg:text-[clamp(2.5rem,5vw,4.25rem)]">
            <span>
              {T.reportTitle}
              <span aria-hidden className="sf-star">
                *
              </span>
            </span>
          </h1>
          <span className="text-[0.9375rem] text-[var(--sf-soft)]">{T.convertedIn(asset.name, longDate(asset.updatedAt), formatSeconds(report.durationSeconds ?? 0))}</span>
        </div>
        <div className="flex w-full gap-2.5 lg:w-auto">
          {doc ? (
            <Link to={`/ar?creation=${doc.id}`} className="sf-glass inline-flex min-h-14 flex-1 items-center justify-center gap-2.5 rounded-full px-5 text-[0.9375rem] font-medium lg:min-h-15 lg:flex-none lg:px-7 lg:text-base">
              <ScanLine size={19} aria-hidden />
              {T.seeAtHome}
            </Link>
          ) : null}
          <button type="button" aria-expanded={picking} disabled={!doc} onClick={() => setPicking((open) => !open)} className="sf-glass-dark relative inline-flex min-h-14 flex-1 items-center justify-center gap-2.5 overflow-hidden rounded-full px-5 text-[0.9375rem] font-medium disabled:opacity-60 lg:min-h-15 lg:flex-none lg:px-7 lg:text-base">
            <span aria-hidden className="sf-sheen" />
            <FolderKanban size={19} aria-hidden />
            {T.addToProject}
          </button>
        </div>
      </div>

      {picking && doc ? (
        <section className="sf-glass-strong sf-rise rounded-[1.75rem] p-4 lg:max-w-xl lg:self-end lg:p-5.5">
          <ProjectPicker orgId={orgId} creationId={doc.id} label={doc.name} flush={flush} />
        </section>
      ) : null}

      <div className="flex flex-wrap items-start gap-5">
        <div className="flex min-w-0 flex-[999_1_37rem] flex-col gap-3.5">
          <section aria-label="Modèle converti" className="sf-glass sf-rise rounded-[2rem] p-3.5" style={{ animationDelay: '0.15s' }}>
            <div className="relative h-56 overflow-hidden rounded-[1.375rem] bg-white/45 lg:h-118">
              {doc ? <ProductViewer doc={doc} showDimensions={false} autoRotate={false} unit={unit} resetSignal={0} /> : null}
              <span className="pointer-events-none absolute top-3.5 left-3.5 flex flex-wrap gap-1.5">
                <span className="sf-glass-dark inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold">
                  <Check size={13} strokeWidth={2.2} aria-hidden />
                  {T.compliant}
                </span>
                <span className="inline-flex h-7 items-center rounded-full bg-white/88 px-2.5 text-xs font-semibold">{formatDimensions(asset.dimensions, unit)}</span>
              </span>
            </div>
          </section>

          <div className="grid grid-cols-2 gap-2 lg:grid-cols-3 lg:gap-3">
            <div className="col-span-2 lg:col-span-1">
              <Stat label={T.maxDeviation} value={deviationValue(report.maxDeviationM)} unit="mm" note={T.measuredNote} delay={0.22}>
                {gauge}
              </Stat>
            </div>
            <Stat label={T.partsFound} value={String(report.partCount ?? 0)} unit="" note={T.partsFoundNote(asset.editability === 'solid')} delay={0.28} />
            <Stat
              label={T.ignored}
              value={String(ignoredCount)}
              unit=""
              note={ignored.length === 0 ? T.ignoredNone : `${ignored.map((item) => IGNORED_LABEL[item.code]?.(item.count) ?? item.code).join(', ')}. ${T.ignoredNote}`}
              delay={0.34}
            />
          </div>

          {report.sourceDimensions && report.modelDimensions ? (
            <section className="sf-glass-strong sf-rise overflow-x-auto rounded-[1.75rem] p-4 lg:p-5.5" style={{ animationDelay: '0.4s' }}>
              <table className="w-full border-collapse text-[0.9375rem] tabular-nums">
                <caption className="pb-2.5 text-left text-xs text-[var(--sf-soft)]">{T.tableCaption}</caption>
                <thead>
                  <tr>
                    {T.tableHead.map((head, index) => (
                      <th key={head} scope="col" className={`pb-2 text-xs font-semibold whitespace-nowrap text-[var(--sf-muted)] ${index === 0 ? 'text-left' : 'pl-3 text-right'}`}>
                        {head}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {AXES.map(([axis, label]) => {
                    const source = report.sourceDimensions?.[axis] ?? 0;
                    const model = report.modelDimensions?.[axis] ?? 0;
                    return (
                      <tr key={axis} className="border-t border-black/10">
                        <th scope="row" className="py-2.5 text-left font-semibold">
                          {label}
                        </th>
                        <td className="py-2.5 pl-3 text-right whitespace-nowrap">{formatMm(source)}</td>
                        <td className="py-2.5 pl-3 text-right whitespace-nowrap">{formatMm(model)}</td>
                        <td className="py-2.5 pl-3 text-right font-semibold whitespace-nowrap">{formatMm(Math.abs(model - source))}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          ) : null}
        </div>

        <aside className="flex min-w-0 flex-[1_1_23rem] flex-col gap-3.5 lg:max-w-115">
          {doc ? <AssetAssistantPanel orgId={orgId} doc={doc} parts={report.parts ?? []} onChange={setPartMaterial} /> : null}
          <section aria-labelledby="materials-title" className="sf-glass-strong sf-rise flex flex-col gap-3 rounded-[1.75rem] p-4 lg:p-5.5" style={{ animationDelay: '0.25s' }}>
            <h2 id="materials-title" className="text-[1.1875rem] font-semibold tracking-[-0.03em]">
              {T.materialsTitle}
            </h2>
            <p className="text-[0.8125rem] leading-snug text-[var(--sf-soft)]">{T.materialsNote}</p>
            {doc ? <PartMaterials doc={doc} parts={report.parts ?? []} onChange={setPartMaterial} /> : null}
          </section>

          <section aria-labelledby="outputs-title" className="sf-glass-strong sf-rise flex flex-col gap-2.5 rounded-[1.75rem] p-4 lg:p-5.5" style={{ animationDelay: '0.32s' }}>
            <h2 id="outputs-title" className="text-[1.1875rem] font-semibold tracking-[-0.03em]">
              {T.outputsTitle}
            </h2>
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              {outputs.map((output) => (
                <li key={output.kind} className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <span className="flex min-w-0 flex-col gap-px">
                    <span className="text-[0.9375rem] font-semibold tracking-tight">{T.output[output.kind]}</span>
                    <span className="text-xs text-[var(--sf-soft)]">
                      {T.outputMeta[output.kind]} · {formatBytes(output.sizeBytes)} · {T.triangles(output.triangles)}
                    </span>
                  </span>
                  {output.maxDeviationM !== null ? (
                    <span className="inline-flex h-6.5 items-center gap-1.5 rounded-full bg-white/88 px-2.5 text-[0.6875rem] font-semibold">
                      <Check size={12} strokeWidth={2.4} aria-hidden />
                      {formatDeviation(output.maxDeviationM)}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
            {notes.map((note) => (
              <p key={note} className="text-xs leading-snug text-[var(--sf-soft)]">
                {note}
              </p>
            ))}
          </section>

          <section aria-labelledby="original-title" className="sf-glass-dark sf-rise flex flex-col gap-2.5 rounded-[1.75rem] p-4 lg:p-5.5" style={{ animationDelay: '0.39s' }}>
            <div className="flex items-center gap-2.5">
              <Lock size={20} aria-hidden />
              <h2 id="original-title" className="text-[1.1875rem] font-semibold tracking-[-0.03em]">
                {T.originalTitle}
              </h2>
            </div>
            <p className="text-sm leading-normal text-white/90">{T.originalDetail(asset.name, formatBytes(asset.sizeBytes), asset.sha256 ? shortHash(asset.sha256) : '—')}</p>
            <button type="button" onClick={() => void downloadOriginal()} className="inline-flex min-h-11 items-center gap-2 self-start text-sm font-medium underline underline-offset-4">
              <Download size={17} aria-hidden />
              {T.downloadOriginal}
            </button>
          </section>

          <section className="sf-card sf-rise flex flex-col gap-1.5 rounded-3xl px-5 py-4.5" style={{ animationDelay: '0.46s' }}>
            <span className="text-xs font-semibold tracking-wider text-[var(--sf-muted)] uppercase">{T.canDo}</span>
            <p className="text-sm leading-normal text-[var(--sf-soft)]">
              <span className="font-semibold text-[var(--sf-ink)]">{(asset.editability === 'solid' ? T.canDoSolid : T.canDoMesh)[0]}</span> {(asset.editability === 'solid' ? T.canDoSolid : T.canDoMesh)[1]}
            </p>
          </section>
          <p role="alert" className="text-sm font-medium text-[var(--sf-signal)]">
            {error ?? ''}
          </p>
        </aside>
      </div>
    </>
  );
}
