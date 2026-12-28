import { CONVERSION_TOLERANCE_M, type Asset } from '@spacefit/contracts';
import { Check, RotateCw, TriangleAlert, Upload } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { errorCode } from '@/features/projects/useProject';
import { markUploaded } from '../api';
import { deviationValue, formatDeviation } from '../format';
import { ASSET_TEXT as T, assetError, NOTE_LABEL, REJECTION_DETAIL } from '../messages';

interface RefusalViewProps {
  orgId: string;
  asset: Asset;
  onRetried: (asset: Asset) => void;
  /** Rouvre la confirmation des cotes pour relancer une conversion. */
  onReconfirm: () => void;
}

/**
 * Un refus dit toujours pourquoi et quoi faire (EF-22), et rappelle que rien n'a été débité (EF-34).
 * Une panne (`failed`) n'est pas un refus du fichier : elle se relance sans le renvoyer.
 */
export function RefusalView({ orgId, asset, onRetried, onReconfirm }: RefusalViewProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rejection = asset.rejection ?? 'failed';
  const detail = REJECTION_DETAIL[rejection];
  const broken = asset.status === 'failed';
  const deviation = rejection === 'out_of_tolerance' ? asset.report?.maxDeviationM : undefined;
  const tolerance = asset.report?.toleranceM ?? CONVERSION_TOLERANCE_M;
  const title = broken ? T.failedTitle : rejection === 'out_of_tolerance' ? T.refusedTitle : T.refusedFile;
  const notes = (asset.report?.notes ?? []).flatMap((note) => (NOTE_LABEL[note] ? [NOTE_LABEL[note]] : []));

  const retryAnalysis = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      onRetried(await markUploaded(orgId, asset.id));
    } catch (cause) {
      setError(assetError(errorCode(cause)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3.5 lg:max-w-2xl">
      <h1 className="sf-title text-[2.125rem] lg:text-[3.5rem]">
        <span>{title[0]}</span>
        <span>
          {title[1]}
          <span aria-hidden className="sf-star">
            *
          </span>
        </span>
      </h1>

      <section className="sf-glass-strong sf-rise flex flex-col gap-2.5 rounded-[1.75rem] p-4 lg:p-5.5" style={{ animationDelay: '0.15s' }}>
        {deviation !== undefined ? (
          <>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[0.6875rem] font-semibold tracking-wider text-[var(--sf-muted)] uppercase">{T.measured}</span>
              <span className="inline-flex h-6.5 items-center gap-1.5 rounded-full border-[1.5px] border-[var(--sf-ink)] px-2.5 text-[0.6875rem] font-semibold">
                <TriangleAlert size={12} strokeWidth={2.4} aria-hidden />
                {T.outOfTolerance}
              </span>
            </div>
            <span className="flex items-baseline gap-1.5">
              <span className="text-[3.25rem] leading-none font-extrabold tracking-[-0.05em] tabular-nums">{deviationValue(deviation)}</span>
              <span className="text-base font-semibold text-[var(--sf-soft)]">mm</span>
            </span>
            <span className="flex flex-col gap-1">
              <span aria-hidden className="relative block h-1.5 rounded-full bg-[var(--sf-ink)]">
                <span className="absolute -top-1.5 h-4.5 w-0.5 bg-[var(--sf-star)]" style={{ left: `${Math.min(100, (tolerance / deviation) * 100)}%` }} />
              </span>
              <span className="flex justify-between text-xs text-[var(--sf-soft)]">
                <span>0</span>
                <span>{T.tolerance(formatDeviation(tolerance))}</span>
              </span>
            </span>
          </>
        ) : null}
        <p className="text-sm leading-normal text-[var(--sf-soft)]">{detail.cause}</p>
        {notes.map((note) => (
          <p key={note} className="text-[0.8125rem] leading-snug text-[var(--sf-soft)]">
            {note}
          </p>
        ))}
      </section>

      <p className="sf-card sf-rise flex items-center gap-2.5 rounded-[1.25rem] px-3.5 py-3 text-[0.8125rem] leading-snug" style={{ animationDelay: '0.24s' }}>
        <Check size={18} strokeWidth={2.2} aria-hidden className="shrink-0" />
        <span>
          <span className="font-semibold">{T.notCharged[0]}</span> {T.notCharged[1]}
        </span>
      </p>

      <section className="sf-glass sf-rise flex flex-col gap-3 rounded-[1.75rem] p-4 lg:p-5.5" style={{ animationDelay: '0.32s' }}>
        <h2 className="text-[1.0625rem] font-semibold tracking-[-0.03em]">{T.solutionsTitle}</h2>
        <ol className="m-0 flex list-none flex-col gap-3 p-0">
          {detail.solutions.map(([name, explanation], index) => (
            <li key={name} className="flex items-start gap-3">
              <span aria-hidden className="grid size-7.5 shrink-0 place-items-center rounded-full bg-white/88 text-[0.8125rem] font-semibold">
                {index + 1}
              </span>
              <span className="flex flex-col gap-0.5">
                <span className="text-[0.9375rem] font-semibold tracking-tight">{name}</span>
                <span className="text-[0.8125rem] leading-snug text-[var(--sf-soft)]">{explanation}</span>
              </span>
            </li>
          ))}
        </ol>
      </section>

      <div className="sf-rise flex flex-col gap-2 lg:flex-row" style={{ animationDelay: '0.4s' }}>
        {broken ? (
          <button type="button" disabled={busy} onClick={() => (asset.analysis ? onReconfirm() : void retryAnalysis())} className="sf-glass-dark relative inline-flex min-h-14 items-center justify-center gap-2.5 overflow-hidden rounded-full px-7 text-base font-medium disabled:opacity-60">
            <span aria-hidden className="sf-sheen" />
            <RotateCw size={19} aria-hidden />
            {asset.analysis ? T.retryConversion : T.retryAnalysis}
          </button>
        ) : null}
        <Link to="/import" className={`${broken ? 'sf-glass' : 'sf-glass-dark'} inline-flex min-h-14 items-center justify-center gap-2.5 rounded-full px-7 text-base font-medium`}>
          <Upload size={19} aria-hidden />
          {T.sendAnother}
        </Link>
      </div>
      <p role="alert" className="text-sm font-medium text-[var(--sf-signal)]">
        {error ?? ''}
      </p>
    </div>
  );
}
