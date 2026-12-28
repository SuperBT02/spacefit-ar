import { FILE_UNITS, FURNITURE_KINDS, type Asset, type AssetFront, type FileUnit, type FurnitureKind } from '@spacefit/contracts';
import { Box, Check, Lock } from 'lucide-react';
import { useId, useState } from 'react';
import { proposeScale, scaledSize, scaleFromKnownDimension, sourceAxis, UNIT_TO_METERS } from '@spacefit/core/import';
import { formatValue } from '@spacefit/core/units';
import { ProductViewer } from '@/features/catalog/components/ProductViewer';
import { fromField } from '@/features/projects/format';
import { errorCode } from '@/features/projects/useProject';
import { cn } from '@/lib/cn';
import { usePrefsStore } from '@/stores/prefsStore';
import { confirmAsset } from '../api';
import { guessFurnitureKind } from '../kinds';
import { ALERT_TEXT, ASSET_TEXT as T, assetError, FRONT_LABEL, KIND_ARTICLE, KIND_LABEL, UNIT_LABEL, UNIT_NAME } from '../messages';
import { usePreview } from '../usePreview';

const FRONTS: readonly AssetFront[] = ['front', 'right', 'back', 'left'];

interface ConfirmStepProps {
  orgId: string;
  asset: Asset;
  onConfirmed: (asset: Asset) => void;
}

function StepHead({ step, children }: { step: number; children: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <span aria-hidden className="sf-glass-dark grid size-7.5 shrink-0 place-items-center rounded-full text-[0.8125rem] font-semibold">
        {step}
      </span>
      <h2 className="text-[1.1875rem] font-semibold tracking-[-0.03em]">{children}</h2>
    </div>
  );
}

/**
 * Confirmation de l'échelle et de la face avant (EF-21). L'artisan voit le meuble coté à l'unité
 * proposée ; il la corrige, ou saisit une cote qu'il connaît. Rien n'est converti avant son accord.
 */
export function ConfirmStep({ orgId, asset, onConfirmed }: ConfirmStepProps) {
  const display = usePrefsStore((state) => state.unit);
  const knownId = useId();
  const kindId = useId();
  const analysis = asset.analysis;
  const raw = analysis?.rawSize ?? { width: 1, depth: 1, height: 1 };

  const [kind, setKind] = useState<FurnitureKind>(() => guessFurnitureKind(asset.name));
  const [unit, setUnit] = useState<FileUnit | null>(() => proposeScale(raw, analysis?.declaredUnit ?? null).unit);
  const [front, setFront] = useState<AssetFront>(analysis?.proposedFront ?? 'front');
  const [known, setKnown] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Une cote connue l'emporte sur l'unité : c'est la mesure de l'artisan qui fait foi.
  const typed = fromField(known);
  const fromKnown = typeof typed === 'number' ? scaleFromKnownDimension(raw[sourceAxis('width', front)], typed) : null;
  const unitScale = fromKnown ? fromKnown.scale : unit ? UNIT_TO_METERS[unit] : null;
  const shownUnit = fromKnown ? fromKnown.unit : unit;
  const size = unitScale === null ? null : scaledSize(raw, unitScale, front);
  const alerts = shownUnit ? proposeScale(raw, shownUnit, kind).alerts : unitScale === null ? (['ambiguous_unit'] as const) : [];
  const preview = usePreview(orgId, asset, unitScale, front);

  if (!analysis) return null;

  const submit = async (): Promise<void> => {
    if (unitScale === null || busy) return;
    setBusy(true);
    setError(null);
    try {
      const scale = typeof typed === 'number' ? ({ mode: 'known', axis: 'width', value: typed } as const) : unit ? ({ mode: 'unit', unit } as const) : null;
      if (!scale) return;
      onConfirmed(await confirmAsset(orgId, asset.id, { scale, front, furnitureKind: kind }));
    } catch (cause) {
      setError(assetError(errorCode(cause)));
    } finally {
      setBusy(false);
    }
  };

  const dimension = (value: number | undefined, label: string) => (
    <span className="flex flex-col gap-0.5">
      <span className="text-4xl leading-none font-extrabold tracking-[-0.05em] tabular-nums lg:text-[2.75rem]">{value === undefined ? '?' : formatValue(value, display)}</span>
      <span className="text-xs text-[var(--sf-soft)]">{label}</span>
    </span>
  );
  const times = (
    <span aria-hidden className="pt-2 text-xl text-[var(--sf-muted)]">
      ×
    </span>
  );

  return (
    <div className="flex flex-wrap items-stretch gap-5">
      <section aria-label="Aperçu du fichier" className="sf-glass sf-rise flex min-w-0 flex-[999_1_35rem] flex-col rounded-[2rem] p-3.5" style={{ animationDelay: '0.15s' }}>
        <div className="relative h-60 flex-1 overflow-hidden rounded-[1.375rem] bg-white/45 lg:h-auto lg:min-h-140">
          {preview.doc ? <ProductViewer doc={preview.doc} showDimensions autoRotate={false} unit={display} resetSignal={0} /> : null}
          <span className="pointer-events-none absolute top-3.5 left-3.5 flex flex-wrap gap-1.5">
            <span className="inline-flex h-7 items-center gap-1.5 rounded-full bg-white/88 px-2.5 text-xs font-semibold">
              <Box size={13} strokeWidth={2.2} aria-hidden />
              {asset.format.toUpperCase()} · {analysis.exact ? T.solids : T.mesh}
            </span>
            <span className="inline-flex h-7 items-center rounded-full bg-white/88 px-2.5 text-xs font-semibold">{T.parts(analysis.parts)}</span>
          </span>
          <span className="pointer-events-none absolute inset-x-3.5 bottom-3.5 hidden text-[0.8125rem] text-[var(--sf-soft)] lg:block">{T.previewNote}</span>
        </div>
      </section>

      <div className="flex min-w-0 flex-[1_1_25rem] flex-col gap-3.5">
        <section className="sf-glass-strong sf-rise flex flex-col gap-3.5 rounded-[1.75rem] p-4 lg:gap-4 lg:p-5.5" style={{ animationDelay: '0.22s' }}>
          <StepHead step={1}>{T.measureQuestion}</StepHead>
          <div className="flex items-start gap-2 lg:gap-3" aria-live="polite">
            {dimension(size?.width, T.width)}
            {times}
            {dimension(size?.depth, T.depth)}
            {times}
            {dimension(size?.height, T.height)}
            <span className="pt-4 text-base font-semibold text-[var(--sf-soft)]">{display}</span>
          </div>
          <p className="text-[0.8125rem] leading-snug text-[var(--sf-soft)] lg:text-sm">
            {analysis.declaredUnit === null ? T.noDeclaredUnit : analysis.exact ? T.exactUnit : T.declaredUnit(UNIT_NAME[analysis.declaredUnit])}
            {size && alerts.length === 0 ? ` ${T.plausible(KIND_ARTICLE[kind])}` : ''}
          </p>
          {alerts.map((alert) => (
            <p key={alert} role="status" className="rounded-2xl bg-[var(--sf-star)]/18 px-3 py-2 text-[0.8125rem] leading-snug font-medium">
              {ALERT_TEXT[alert]}
            </p>
          ))}
          <div role="group" aria-label={T.unitLabel} className="flex gap-1 rounded-full bg-black/[0.07] p-1">
            {FILE_UNITS.map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={shownUnit === option}
                onClick={() => {
                  setUnit(option);
                  setKnown('');
                }}
                className={cn('min-h-11 flex-1 rounded-full text-sm font-medium', shownUnit === option && 'sf-glass-dark')}
              >
                {UNIT_LABEL[option]}
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={knownId} className="text-[0.8125rem] text-[var(--sf-soft)]">
              {T.knownLabel}
            </label>
            <span className={cn('flex min-h-13 items-center gap-2 rounded-2xl border bg-white/88 px-4', typed === undefined ? 'border-[var(--sf-signal)]' : 'border-transparent')}>
              <input
                id={knownId}
                value={known}
                onChange={(event) => setKnown(event.target.value)}
                inputMode="decimal"
                autoComplete="off"
                placeholder="Ex. 160"
                aria-invalid={typed === undefined}
                className="min-w-0 flex-1 bg-transparent text-[1.0625rem] font-semibold tabular-nums"
              />
              <span aria-hidden className="text-sm text-[var(--sf-muted)]">
                cm
              </span>
            </span>
            {fromKnown ? <span className="text-xs text-[var(--sf-soft)]">{fromKnown.unit ? T.knownApplied(UNIT_NAME[fromKnown.unit]) : T.knownFree}</span> : null}
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={kindId} className="text-[0.8125rem] text-[var(--sf-soft)]">
              {T.kindLabel}
            </label>
            <select id={kindId} value={kind} onChange={(event) => setKind(FURNITURE_KINDS.find((option) => option === event.target.value) ?? 'autre')} className="min-h-13 rounded-2xl bg-white/88 px-4 text-[0.9375rem] font-medium">
              {FURNITURE_KINDS.map((option) => (
                <option key={option} value={option}>
                  {KIND_LABEL[option]}
                </option>
              ))}
            </select>
          </div>
        </section>

        <section className="sf-glass-strong sf-rise flex flex-col gap-3 rounded-[1.75rem] p-4 lg:gap-3.5 lg:p-5.5" style={{ animationDelay: '0.29s' }}>
          <StepHead step={2}>{T.frontQuestion}</StepHead>
          <div role="radiogroup" aria-label={T.frontQuestion} className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            {FRONTS.map((side) => (
              <button
                key={side}
                type="button"
                role="radio"
                aria-checked={front === side}
                onClick={() => setFront(side)}
                className={cn('sf-card flex min-w-0 flex-col gap-1.5 rounded-[1.25rem] p-1.5 pb-2.5 text-left', front === side && 'outline-2 -outline-offset-2 outline-[var(--sf-ink)]')}
              >
                <span className="relative grid h-21 place-items-center overflow-hidden rounded-[0.9375rem] bg-white/50 lg:h-24">
                  {preview.sides[side] ? <img src={preview.sides[side]} alt="" className="size-full object-contain" /> : null}
                  {front === side ? (
                    <span aria-hidden className="sf-glass-dark absolute top-1.5 left-1.5 grid size-6 place-items-center rounded-full">
                      <Check size={13} strokeWidth={2.4} />
                    </span>
                  ) : null}
                </span>
                <span className="px-1.5 text-[0.8125rem] font-semibold">{FRONT_LABEL[side]}</span>
                <span className="px-1.5 text-[0.6875rem] font-medium text-[var(--sf-soft)]">{side === analysis.proposedFront ? T.proposed : ' '}</span>
              </button>
            ))}
          </div>
          <p className="text-[0.8125rem] leading-snug text-[var(--sf-soft)]">{analysis.frontConfident ? T.frontNote : `${T.frontUnsure} ${T.frontNote}`}</p>
        </section>

        <div className="sf-rise flex flex-col gap-2.5" style={{ animationDelay: '0.36s' }}>
          <button type="button" onClick={() => void submit()} disabled={unitScale === null || typed === undefined || busy} className="sf-glass-dark relative inline-flex min-h-15 items-center justify-center gap-2.5 overflow-hidden rounded-full px-7 text-[1.0625rem] font-medium disabled:opacity-55 lg:min-h-16">
            <span aria-hidden className="sf-sheen" />
            <Check size={19} aria-hidden />
            {busy ? T.converting : T.convert}
          </button>
          <p role="alert" className="text-sm font-medium text-[var(--sf-signal)]">
            {error ?? (unitScale === null ? T.chooseUnitFirst : '')}
          </p>
          <p className="flex items-start gap-2 text-[0.8125rem] leading-snug text-[var(--sf-soft)]">
            <Lock size={16} aria-hidden className="mt-0.5 shrink-0" />
            {T.rule}
          </p>
        </div>
      </div>
    </div>
  );
}
