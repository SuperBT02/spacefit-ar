import { formatFromFileName, type Asset, type ListAssetsResponse } from '@spacefit/contracts';
import { ChevronLeft, ChevronRight, FileBox, Upload } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { formatDimensions } from '@spacefit/core/units';
import { scaledSize, UNIT_TO_METERS } from '@spacefit/core/import';
import { AccountScreen } from '@/features/account/components/AccountScreen';
import { WorkshopNav } from '@/features/account/components/WorkshopNav';
import { useSessionStore } from '@/features/account/sessionStore';
import { errorCode } from '@/features/projects/useProject';
import { cn } from '@/lib/cn';
import { usePrefsStore } from '@/stores/prefsStore';
import { createAsset, listAssets, markUploaded, uploadFile } from './api';
import { AssetStatusPill } from './components/AssetStatusPill';
import { AssetThumb } from './components/AssetThumb';
import { formatBytes, formatDeviation } from './format';
import { maxAssetBytes } from './limits';
import { ASSET_TEXT as T, assetError, DWG_REFUSAL, FBX_REFUSAL } from './messages';
import { isWorking } from './useAsset';

const FORMATS = ['STEP', 'GLB', 'OBJ', 'STL'] as const;
// Le FBX et le DWG restent sélectionnables : ils sont refusés avec leur conseil, pas ignorés en silence.
const ACCEPT = '.step,.stp,.glb,.obj,.stl,.fbx,.dwg';
const POLL_MS = 2500;

/** Ligne sous le nom d'un fichier : ce qu'on sait de lui à cette étape. */
function describe(asset: Asset, unit: 'cm' | 'mm'): string {
  const head = `${asset.format.toUpperCase()} · ${formatBytes(asset.sizeBytes)}`;
  if (asset.status === 'ready' && asset.report?.maxDeviationM !== undefined) {
    return `${head} · ${T.partsAndDeviation(asset.report.partCount ?? 0, formatDeviation(asset.report.maxDeviationM))}`;
  }
  if (asset.status === 'rejected' && asset.rejection === 'out_of_tolerance' && asset.report?.maxDeviationM !== undefined) {
    return `${head} · ${T.rejectedLine(formatDeviation(asset.report.maxDeviationM))}`;
  }
  if (asset.status === 'needs_confirmation' && asset.analysis) {
    const { declaredUnit, rawSize } = asset.analysis;
    if (declaredUnit === null) return `${head} · ${T.noUnit}`;
    return `${head} · ${T.readDimensions(formatDimensions(scaledSize(rawSize, UNIT_TO_METERS[declaredUnit], asset.analysis.proposedFront), unit))}`;
  }
  if (asset.dimensions) return `${head} · ${formatDimensions(asset.dimensions, unit)}`;
  return head;
}

/** Import d'un fichier d'atelier : dépôt, envoi par lien signé, et les fichiers déjà importés. */
export function ImportPage() {
  const sessionStatus = useSessionStore((state) => state.status);
  const orgId = useSessionStore((state) => state.organizations[0]?.id);
  const unit = usePrefsStore((state) => state.unit);
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [data, setData] = useState<ListAssetsResponse | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [sending, setSending] = useState<{ name: string; fraction: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const reload = useCallback(async () => {
    if (!orgId) return;
    try {
      setData(await listAssets(orgId));
    } catch (cause) {
      setMessage(assetError(errorCode(cause)));
    }
  }, [orgId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // Tant qu'un fichier est en analyse ou en conversion, la liste se relit seule.
  const busy = data?.assets.some(isWorking) ?? false;
  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(() => void reload(), POLL_MS);
    return () => clearTimeout(timer);
  }, [busy, data, reload]);

  const send = useCallback(
    async (file: File) => {
      if (!orgId || sending) return;
      setMessage(null);
      // Refus avant tout envoi : le DWG avec son conseil (EF-20), puis la taille.
      const format = formatFromFileName(file.name);
      if (!format.ok) return setMessage(format.reason === 'dwg' ? DWG_REFUSAL : format.reason === 'fbx' ? FBX_REFUSAL : assetError('unsupported_format'));
      if (file.size > maxAssetBytes()) return setMessage(assetError('file_too_large'));
      if (file.size === 0) return setMessage('Ce fichier est vide.');
      setSending({ name: file.name, fraction: 0 });
      try {
        const { asset, upload } = await createAsset(orgId, { name: file.name, sizeBytes: file.size });
        await uploadFile(upload, file, (fraction) => setSending({ name: file.name, fraction }));
        await markUploaded(orgId, asset.id);
        navigate(`/import/${asset.id}`);
      } catch (cause) {
        setMessage(assetError(errorCode(cause)));
        void reload();
      } finally {
        setSending(null);
      }
    },
    [navigate, orgId, reload, sending],
  );

  const onDrop = (event: DragEvent): void => {
    event.preventDefault();
    setDragging(false);
    const [file] = event.dataTransfer.files;
    if (file) void send(file);
  };

  if (sessionStatus === 'signed-out') return <Navigate to="/connexion" replace />;

  const assets = data?.assets ?? [];
  const waiting = assets.filter((asset) => asset.status === 'needs_confirmation').length;
  const percent = Math.round((sending?.fraction ?? 0) * 100);

  return (
    <AccountScreen layout="page" className="pb-28 lg:gap-7 lg:pb-12">
      <WorkshopNav current="creations" />
      <Link to="/atelier/creations" className="inline-flex min-h-11 items-center gap-1.5 self-start text-sm font-medium">
        <ChevronLeft size={16} aria-hidden />
        {T.back}
      </Link>

      <div className="-mt-2 flex flex-col gap-3">
        <h1 className="sf-display text-[2.375rem] lg:text-[clamp(2.5rem,5vw,4.25rem)]">
          <span>
            {T.title}
            <span aria-hidden className="sf-star">
              *
            </span>
          </span>
        </h1>
        <span className="text-[0.9375rem] text-[var(--sf-soft)]">{T.intro}</span>
      </div>

      <div className="flex flex-wrap items-stretch gap-5">
        <section aria-labelledby="drop-title" className="sf-glass sf-rise flex min-w-0 flex-[1_1_26rem] flex-col rounded-[2rem] p-3.5" style={{ animationDelay: '0.15s' }}>
          <div
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={cn(
              'flex flex-1 flex-col items-center justify-center gap-4 rounded-[1.375rem] border-2 border-dashed px-5 py-7 text-center lg:gap-4.5 lg:px-7 lg:py-10',
              dragging ? 'border-[var(--sf-ink)] bg-white/50' : 'border-black/45',
            )}
          >
            <span aria-hidden className="sf-glass-dark hidden size-18 place-items-center rounded-3xl lg:grid">
              <Upload size={30} />
            </span>
            <h2 id="drop-title" className="text-xl leading-[1.05] font-extrabold tracking-[-0.04em] lg:text-3xl">
              {dragging ? T.dropHere : T.dropTitle}
            </h2>
            <p className="max-w-90 text-sm leading-normal text-[var(--sf-soft)] lg:text-[0.9375rem]">{T.dropDetail}</p>
            <input ref={input} type="file" accept={ACCEPT} className="sr-only" tabIndex={-1} aria-hidden onChange={(event) => {
              const [file] = event.target.files ?? [];
              event.target.value = '';
              if (file) void send(file);
            }} />
            <button type="button" disabled={sending !== null} onClick={() => input.current?.click()} className="sf-glass-dark relative inline-flex min-h-14 w-full items-center justify-center gap-2.5 overflow-hidden rounded-full px-7 text-base font-medium disabled:opacity-70 lg:min-h-15 lg:w-auto">
              <span aria-hidden className="sf-sheen" />
              <FileBox size={19} aria-hidden />
              {sending ? T.sending(percent) : T.choose}
            </button>
            {sending ? (
              <span role="progressbar" aria-label={T.sendingName(sending.name)} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="block h-1.5 w-full max-w-80 overflow-hidden rounded-full bg-black/12">
                <span className="block h-full rounded-full bg-[var(--sf-ink)]" style={{ width: `${percent}%` }} />
              </span>
            ) : null}
            <ul aria-label="Formats acceptés" className="m-0 flex list-none flex-wrap justify-center gap-1.5 p-0">
              {FORMATS.map((format) => (
                <li key={format} className="inline-flex h-7.5 items-center rounded-full bg-white/88 px-2.5 text-[0.8125rem] font-semibold">
                  {format}
                </li>
              ))}
            </ul>
            <p className="text-[0.8125rem] text-[var(--sf-soft)]">{T.dwgHint}</p>
          </div>
        </section>

        <section aria-labelledby="next-title" className="sf-glass-strong sf-rise hidden min-w-0 flex-[1_1_21rem] flex-col gap-4.5 rounded-[2rem] px-7 py-6.5 lg:flex" style={{ animationDelay: '0.22s' }}>
          <h2 id="next-title" className="text-xl font-semibold tracking-[-0.03em]">
            {T.nextTitle}
          </h2>
          <ol className="m-0 flex flex-1 list-none flex-col justify-between gap-3.5 p-0">
            {T.steps.map(([title, detail], index) => (
              <li key={title} className="flex items-start gap-3.5">
                <span aria-hidden className="grid size-8.5 shrink-0 place-items-center rounded-full bg-white/88 text-sm font-semibold">
                  {index + 1}
                </span>
                <span className="flex flex-col gap-0.5">
                  <span className="font-semibold tracking-tight">{title}</span>
                  <span className="text-sm leading-snug text-[var(--sf-soft)]">{detail}</span>
                </span>
              </li>
            ))}
          </ol>
        </section>
      </div>

      <p role="alert" className="min-h-5 text-sm font-medium text-[var(--sf-signal)]">
        {message ?? ''}
      </p>

      <section aria-labelledby="files-title" className="flex flex-col gap-3.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2.5">
          <h2 id="files-title" className="text-[1.625rem] font-extrabold tracking-[-0.04em]">
            {T.filesTitle}
          </h2>
          {data ? (
            <span className="text-sm text-[var(--sf-soft)]">
              {T.filesCount(assets.length, waiting)} · {T.usage(data.usage.used, data.usage.limit)}
            </span>
          ) : null}
        </div>
        {data === null && !message ? (
          <p role="status" className="text-sm text-[var(--sf-muted)]">
            {T.loading}
          </p>
        ) : null}
        {data !== null && assets.length === 0 ? <p className="text-sm text-[var(--sf-muted)]">{T.empty}</p> : null}
        <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
          {assets.map((asset, index) => (
            <li key={asset.id} className="sf-rise" style={{ animationDelay: `${0.25 + 0.06 * Math.min(index, 8)}s` }}>
              <Link to={`/import/${asset.id}`} aria-label={T.open(asset.name)} className="sf-card flex items-center gap-3 rounded-3xl p-2.5 pr-3 lg:gap-3.5 lg:p-3 lg:pr-4">
                <AssetThumb asset={asset} className="size-14 lg:size-16" />
                <span className="flex min-w-0 flex-1 flex-col gap-1 lg:flex-row lg:items-center lg:gap-3.5">
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="truncate text-[0.9375rem] font-semibold tracking-tight lg:text-[1.0625rem]">{asset.name}</span>
                    <span className="text-xs leading-snug text-[var(--sf-soft)] lg:text-[0.8125rem]">{isWorking(asset) ? `${asset.format.toUpperCase()} · ${T.remaining}` : describe(asset, unit)}</span>
                  </span>
                  <AssetStatusPill asset={asset} className="self-start lg:self-center" />
                </span>
                <ChevronRight size={16} aria-hidden className="shrink-0 text-[var(--sf-muted)]" />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </AccountScreen>
  );
}
