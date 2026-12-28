import { ChevronLeft } from 'lucide-react';
import { useState } from 'react';
import { Link, Navigate, useParams } from 'react-router';
import { AccountScreen } from '@/features/account/components/AccountScreen';
import { WorkshopNav } from '@/features/account/components/WorkshopNav';
import { useSessionStore } from '@/features/account/sessionStore';
import { formatBytes } from './format';
import { ConfirmStep } from './components/ConfirmStep';
import { RefusalView } from './components/RefusalView';
import { ReportView } from './components/ReportView';
import { ASSET_TEXT as T, assetError } from './messages';
import { useAsset } from './useAsset';

/**
 * Un fichier importé, à l'étape où il en est : analyse en cours, cotes à confirmer, conversion
 * en cours, rapport de fidélité, ou refus expliqué.
 */
export function AssetPage() {
  const { assetId } = useParams();
  const sessionStatus = useSessionStore((state) => state.status);
  const orgId = useSessionStore((state) => state.organizations[0]?.id);
  const { asset, loadError, setAsset } = useAsset(orgId, assetId);
  const [reconfirming, setReconfirming] = useState(false);

  if (sessionStatus === 'signed-out') return <Navigate to="/connexion" replace />;

  const working = asset?.status === 'analysing' || asset?.status === 'converting' || asset?.status === 'uploading';
  const confirming = asset?.status === 'needs_confirmation' || (reconfirming && asset?.analysis && (asset.status === 'failed' || asset.status === 'rejected'));

  return (
    <AccountScreen layout="page" className="pb-28 lg:gap-7 lg:pb-12">
      <WorkshopNav current="creations" />
      <Link to="/import" className="inline-flex min-h-11 items-center gap-1.5 self-start text-sm font-medium">
        <ChevronLeft size={16} aria-hidden />
        {T.backToFiles}
      </Link>

      {loadError ? (
        <p role="alert" className="text-sm font-medium text-[var(--sf-signal)]">
          {assetError(loadError)}
        </p>
      ) : null}
      {!asset && !loadError ? (
        <p role="status" className="text-sm text-[var(--sf-muted)]">
          {T.loading}
        </p>
      ) : null}

      {asset && orgId && working ? (
        <section className="sf-glass-strong sf-rise flex flex-col gap-3.5 rounded-[2rem] p-5 lg:max-w-xl lg:p-7" aria-live="polite">
          <h1 className="text-[1.75rem] leading-[1.05] font-extrabold tracking-[-0.04em] lg:text-4xl">
            {asset.status === 'analysing' ? T.workingAnalysis : asset.status === 'converting' ? T.workingConversion : T.workingUpload}
          </h1>
          <p className="text-sm text-[var(--sf-soft)]">
            {asset.name} · {formatBytes(asset.sizeBytes)}
          </p>
          {asset.status === 'uploading' ? null : (
            <>
              <span role="progressbar" aria-label={asset.status === 'analysing' ? T.workingAnalysis : T.workingConversion} className="block h-1.5 overflow-hidden rounded-full bg-black/12">
                <span className="block h-full w-2/5 rounded-full bg-[var(--sf-ink)] motion-safe:animate-pulse" style={{ marginLeft: asset.status === 'analysing' ? '20%' : '60%' }} />
              </span>
              <span className="text-xs font-semibold text-[var(--sf-muted)]">{T.stepOf(asset.status === 'analysing' ? 2 : 4)}</span>
            </>
          )}
          <p className="text-sm leading-normal text-[var(--sf-soft)]">
            {asset.status === 'analysing' ? T.workingAnalysisDetail : asset.status === 'converting' ? T.workingConversionDetail : T.workingUploadDetail}
          </p>
        </section>
      ) : null}

      {asset && orgId && confirming ? (
        <>
          <div className="-mt-2 flex flex-col gap-3">
            <h1 className="sf-display text-[2.375rem] lg:text-[clamp(2.5rem,5vw,4.25rem)]">
              <span>
                {T.checkTitle}
                <span aria-hidden className="sf-star">
                  *
                </span>
              </span>
            </h1>
            <span className="text-[0.9375rem] text-[var(--sf-soft)]">{T.analysed(asset.name, formatBytes(asset.sizeBytes))}</span>
          </div>
          <ConfirmStep
            key={asset.id}
            orgId={orgId}
            asset={asset}
            onConfirmed={(next) => {
              setReconfirming(false);
              setAsset(next);
            }}
          />
        </>
      ) : null}

      {asset && orgId && asset.status === 'ready' ? <ReportView key={asset.id} orgId={orgId} asset={asset} /> : null}

      {asset && orgId && !confirming && (asset.status === 'rejected' || asset.status === 'failed') ? (
        <RefusalView orgId={orgId} asset={asset} onRetried={setAsset} onReconfirm={() => setReconfirming(true)} />
      ) : null}
    </AccountScreen>
  );
}
