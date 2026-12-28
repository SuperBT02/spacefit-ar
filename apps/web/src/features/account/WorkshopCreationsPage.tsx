import { Box, Check, Clock, LayoutGrid, PencilRuler, Plus, ScanLine, Smartphone, TriangleAlert, WifiOff, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router';
import { formatDimensions } from '@spacefit/core/units';
import { cn } from '@/lib/cn';
import { listCreations, type StoredCreation } from '@/lib/persistence/creations';
import { listConflictCopies, listDeviceOnly, listForeignIds, listMetas } from '@/lib/sync/syncStorage';
import { usePrefsStore } from '@/stores/prefsStore';
import { AccountScreen } from './components/AccountScreen';
import { CreationThumb } from './components/CreationThumb';
import { ACCOUNT_TEXT as T } from './messages';
import { useSessionStore } from './sessionStore';
import { useSyncStore } from './syncStore';

type SyncStatus = 'synced' | 'pending' | 'conflict' | 'device';
type Filter = 'all' | 'synced' | 'pending' | 'conflict';

interface Row {
  creation: StoredCreation;
  status: SyncStatus;
}

const STATUS: Record<SyncStatus, { label: string; icon: LucideIcon; className: string }> = {
  synced: { label: T.statusSynced, icon: Check, className: 'text-[var(--sf-ink)]' },
  pending: { label: T.statusPending, icon: Clock, className: 'text-[var(--sf-soft)]' },
  conflict: { label: T.statusConflict, icon: TriangleAlert, className: 'text-[var(--sf-signal)]' },
  device: { label: T.statusDevice, icon: Smartphone, className: 'text-[var(--sf-soft)]' },
};

const FILTERS: ReadonlyArray<{ id: Filter; label: string }> = [
  { id: 'all', label: T.filterAll },
  { id: 'synced', label: T.filterSynced },
  { id: 'pending', label: T.filterPending },
  { id: 'conflict', label: T.filterConflict },
];

/** Lit le stockage local et déduit l'état de chaque création pour cet atelier. */
async function loadRows(orgId: string): Promise<Row[]> {
  const [creations, metas, deviceOnly, conflicts, foreign] = await Promise.all([
    listCreations(),
    listMetas(orgId),
    listDeviceOnly(orgId),
    listConflictCopies(orgId),
    listForeignIds(orgId),
  ]);
  const synced = new Map(metas.map((meta) => [meta.id, meta.syncedUpdatedAt]));
  return creations
    .filter((creation) => !foreign.has(creation.doc.id))
    .map((creation) => {
      const id = creation.doc.id;
      const upToDate = (synced.get(id) ?? -1) >= creation.updatedAt;
      const status: SyncStatus = deviceOnly.includes(id) ? 'device' : conflicts.includes(id) ? 'conflict' : upToDate ? 'synced' : 'pending';
      return { creation, status };
    });
}

/** Les créations de l'atelier, avec leur état de synchronisation. */
export function WorkshopCreationsPage() {
  const sessionStatus = useSessionStore((state) => state.status);
  const organization = useSessionStore((state) => state.organizations[0]);
  const signOut = useSessionStore((state) => state.signOut);
  const phase = useSyncStore((state) => state.phase);
  const generation = useSyncStore((state) => state.generation);
  const runSync = useSyncStore((state) => state.run);
  const unit = usePrefsStore((state) => state.unit);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const orgId = organization?.id;

  // Synchronise à l'ouverture, puis à chaque retour du réseau.
  useEffect(() => {
    if (!orgId) return;
    const sync = () => void runSync(orgId);
    sync();
    window.addEventListener('online', sync);
    return () => window.removeEventListener('online', sync);
  }, [orgId, runSync]);

  useEffect(() => {
    if (!orgId) return;
    let cancelled = false;
    loadRows(orgId).then(
      (loaded) => !cancelled && setRows(loaded),
      () => !cancelled && setRows([]),
    );
    return () => {
      cancelled = true;
    };
  }, [orgId, generation]);

  if (sessionStatus === 'signed-out') return <Navigate to="/connexion" replace />;

  const visible = rows?.filter((row) => filter === 'all' || row.status === filter) ?? [];
  const pendingCount = rows?.filter((row) => row.status === 'pending').length ?? 0;
  const initials = (organization?.name ?? '')
    .split(/\s+/)
    .map((word) => word[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <AccountScreen layout="page" className="pb-28 lg:gap-6 lg:pb-12">
      <header className="flex items-center justify-between">
        <svg role="img" aria-label="SpaceFit" width="34" height="34" viewBox="0 0 34 34">
          <path d="M9 3h22v22l-6 6H3V9z" fill="currentColor" />
          <path d="M12 12h10v10H12z" fill="var(--sf-ground)" />
        </svg>
        {/* Téléphone : pilule fixée en bas. Grand écran : la même barre, dans l'en-tête, avec ses libellés. */}
        <nav
          aria-label="Navigation principale"
          className="sf-glass-strong fixed inset-x-4 bottom-4 z-10 mx-auto flex h-15.5 max-w-md items-center justify-between rounded-full px-2 lg:static lg:mx-0 lg:h-14.5 lg:max-w-none lg:gap-1 lg:px-1.5"
        >
          <NavIcon to="/atelier/creations" icon={Box} label={T.navCreations} current />
          <NavIcon to="/" icon={LayoutGrid} label={T.navCatalog} />
          <Link to="/studio?nouveau=1" className="inline-flex h-11.5 items-center gap-1.5 rounded-full bg-white px-4 text-[0.8125rem] font-medium">
            <Plus size={16} aria-hidden />
            {T.create}
          </Link>
          <NavIcon to="/ar" icon={ScanLine} label={T.navTry} />
          <NavIcon to="/studio" icon={PencilRuler} label={T.navStudio} />
        </nav>
        <button
          type="button"
          onClick={() => void signOut()}
          aria-label={T.workshopMenu(organization?.name ?? '')}
          title={organization?.name}
          className="sf-glass-dark grid size-11.5 place-items-center rounded-2xl text-[0.8125rem] font-semibold"
        >
          {initials}
        </button>
      </header>

      <h1 className="sf-title text-[2.125rem] lg:text-[3.5rem]">
        <span>{T.creationsTitle[0]}</span>
        <span>
          {T.creationsTitle[1]}
          <span aria-hidden className="text-[var(--sf-signal)]">
            *
          </span>
        </span>
      </h1>

      <div role="group" aria-label="Filtrer" className="-mx-5 flex gap-1.5 overflow-x-auto px-5 pb-1">
        {FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={filter === item.id}
            onClick={() => setFilter(item.id)}
            className={cn('min-h-11.5 shrink-0 rounded-2xl px-4 text-[0.8125rem] font-medium', filter === item.id ? 'sf-glass-dark' : 'sf-glass')}
          >
            {item.label}
          </button>
        ))}
      </div>

      <SyncBanner phase={phase} pendingCount={pendingCount} onRetry={() => orgId && void runSync(orgId)} />

      {rows !== null && rows.length === 0 ? (
        <div className="sf-glass sf-rise flex flex-col gap-1.5 rounded-[1.75rem] p-5 lg:max-w-xl lg:p-7">
          <p className="text-lg font-semibold tracking-tight">{T.emptyTitle}</p>
          <p className="text-sm leading-normal text-[var(--sf-muted)]">{T.emptyDetail}</p>
        </div>
      ) : null}
      {rows !== null && rows.length > 0 && visible.length === 0 ? <p className="px-1 text-sm text-[var(--sf-muted)]">{T.emptyFilter}</p> : null}

      <ul className="grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-4 lg:gap-4">
        {visible.map(({ creation, status }, index) => {
          const state = STATUS[status];
          return (
            <li key={creation.doc.id} className="sf-rise" style={{ animationDelay: `${0.1 + 0.06 * Math.min(index, 8)}s` }}>
              <Link
                to={`/studio?id=${creation.doc.id}`}
                aria-label={T.openInStudio(creation.doc.name)}
                className="sf-card flex h-full flex-col gap-1.5 rounded-[1.75rem] p-3 lg:gap-2 lg:p-4"
              >
                <CreationThumb blob={creation.thumbnail} className="h-24 w-full object-contain lg:h-44" />
                <span className="text-sm font-semibold leading-tight tracking-tight lg:text-lg">{creation.doc.name}</span>
                <span className="text-xs text-[var(--sf-muted)]">{creation.pieceCount > 0 ? formatDimensions(creation.size, unit) : T.emptyCreation}</span>
                <span className={cn('mt-auto inline-flex items-center gap-1.5 text-[0.6875rem] font-medium', state.className)}>
                  <state.icon size={13} strokeWidth={2.2} aria-hidden />
                  {state.label}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>

    </AccountScreen>
  );
}

interface SyncBannerProps {
  phase: 'idle' | 'syncing' | 'offline' | 'error';
  pendingCount: number;
  onRetry: () => void;
}

function SyncBanner({ phase, pendingCount, onRetry }: SyncBannerProps) {
  if (phase === 'idle') return <p role="status" className="sr-only" />;
  const offline = phase === 'offline';
  return (
    <div role="status" className="sf-glass sf-rise flex items-center gap-3 rounded-3xl px-3.5 py-3">
      <span aria-hidden className="sf-glass-dark grid size-10.5 shrink-0 place-items-center rounded-full">
        {offline ? <WifiOff size={18} /> : phase === 'error' ? <TriangleAlert size={18} /> : <Clock size={18} />}
      </span>
      {phase === 'syncing' ? (
        <span className="text-sm font-semibold">{T.syncing}</span>
      ) : (
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-sm font-semibold">{offline ? T.offlineTitle : T.syncErrorTitle}</span>
          <span className="text-xs text-[var(--sf-muted)]">{offline ? T.offlineDetail(pendingCount) : T.syncErrorDetail}</span>
        </span>
      )}
      {phase === 'error' ? (
        <button type="button" onClick={onRetry} className="min-h-11 shrink-0 rounded-full bg-white/70 px-3.5 text-[0.8125rem] font-medium">
          {T.retry}
        </button>
      ) : null}
    </div>
  );
}

interface NavIconProps {
  to: string;
  icon: LucideIcon;
  label: string;
  current?: boolean;
}

function NavIcon({ to, icon: Icon, label, current = false }: NavIconProps) {
  return (
    <Link
      to={to}
      aria-label={label}
      aria-current={current ? 'page' : undefined}
      title={label}
      className={cn('inline-flex h-11.5 min-w-11.5 items-center justify-center gap-2 rounded-full text-sm font-medium lg:px-4', current && 'sf-glass-dark')}
    >
      <Icon size={20} aria-hidden />
      <span aria-hidden className="max-lg:hidden">
        {label}
      </span>
    </Link>
  );
}
