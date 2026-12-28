import type { ProjectStatus, ProjectSummary } from '@spacefit/contracts';
import { ArrowUpRight, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router';
import { AccountScreen } from '@/features/account/components/AccountScreen';
import { WorkshopNav } from '@/features/account/components/WorkshopNav';
import { useSessionStore } from '@/features/account/sessionStore';
import { useSyncStore } from '@/features/account/syncStore';
import { cn } from '@/lib/cn';
import { listProjects } from './api';
import { CreationCover } from './components/CreationCover';
import { StatusPill } from './components/StatusPill';
import { PROJECT_TEXT as T, projectError, STATUS_LABEL, STATUS_NEXT } from './messages';
import { errorCode, type ProjectErrorCode } from './useProject';

type Filter = 'all' | ProjectStatus;

/** Les projets clients de l'atelier, avec ce que chacun attend. */
export function ProjectsPage() {
  const sessionStatus = useSessionStore((state) => state.status);
  const orgId = useSessionStore((state) => state.organizations[0]?.id);
  const runSync = useSyncStore((state) => state.run);
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [error, setError] = useState<ProjectErrorCode | null>(null);
  const [filter, setFilter] = useState<Filter>('all');

  useEffect(() => {
    if (!orgId) return;
    let cancelled = false;
    // Les vignettes viennent des créations de l'appareil : on s'assure qu'elles sont à jour.
    void runSync(orgId);
    listProjects(orgId).then(
      (loaded) => !cancelled && setProjects(loaded),
      (cause: unknown) => !cancelled && setError(errorCode(cause)),
    );
    return () => {
      cancelled = true;
    };
  }, [orgId, runSync]);

  if (sessionStatus === 'signed-out') return <Navigate to="/connexion" replace />;

  const counts = new Map<ProjectStatus, number>();
  for (const project of projects ?? []) counts.set(project.status, (counts.get(project.status) ?? 0) + 1);
  const filters: Filter[] = ['all', ...[...counts.keys()].sort((a, b) => Object.keys(STATUS_LABEL).indexOf(a) - Object.keys(STATUS_LABEL).indexOf(b))];
  const visible = projects?.filter((project) => filter === 'all' || project.status === filter) ?? [];

  return (
    <AccountScreen layout="page" className="pb-28 lg:gap-7 lg:pb-12">
      <WorkshopNav current="projects" />

      <div className="flex flex-wrap items-end justify-between gap-5 lg:pt-3">
        <div className="flex min-w-0 flex-col gap-4 lg:gap-5.5">
          <div className="hidden max-w-140 justify-between text-[0.8125rem] leading-snug text-[var(--sf-soft)] lg:flex">
            <span>
              {T.listCaptionLeft[0]}
              <br />
              {T.listCaptionLeft[1]}
            </span>
            <span className="text-center">
              {T.listCaptionCenter[0]}
              <br />
              {T.listCaptionCenter[1]}
            </span>
            <span>{T.listCount(projects?.length ?? 0)}</span>
          </div>
          <h1 className="sf-display -ml-0.5 text-[3.25rem] lg:-ml-1.5 lg:text-[clamp(3.5rem,8.3vw,7.5rem)]">
            <span>
              {T.listTitle}
              <span aria-hidden className="sf-star">
                *
              </span>
            </span>
          </h1>
        </div>
        <Link to="/projets/nouveau" className="sf-glass-dark sf-rise relative inline-flex min-h-15 items-center gap-2.5 overflow-hidden rounded-full px-7 text-base font-medium" style={{ animationDelay: '0.3s' }}>
          <span aria-hidden className="sf-sheen" />
          <Plus size={19} aria-hidden />
          {T.newProject}
        </Link>
      </div>

      {filters.length > 2 ? (
        <div role="group" aria-label="Filtrer" className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1">
          {filters.map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={filter === item}
              onClick={() => setFilter(item)}
              className={cn('min-h-11.5 shrink-0 rounded-full px-4.5 text-sm font-medium', filter === item ? 'sf-glass-dark' : 'sf-glass')}
            >
              {item === 'all' ? `${T.filterAll} · ${projects?.length ?? 0}` : `${STATUS_LABEL[item]} · ${counts.get(item) ?? 0}`}
            </button>
          ))}
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="text-sm font-medium text-[var(--sf-signal)]">
          {projectError(error)}
        </p>
      ) : null}
      {projects === null && !error ? (
        <p role="status" className="text-sm text-[var(--sf-muted)]">
          {T.loading}
        </p>
      ) : null}
      {projects?.length === 0 ? (
        <div className="sf-glass sf-rise flex flex-col gap-1.5 rounded-[1.75rem] p-5 lg:max-w-xl lg:p-7">
          <p className="text-lg font-semibold tracking-tight">{T.emptyTitle}</p>
          <p className="text-sm leading-normal text-[var(--sf-muted)]">{T.emptyDetail}</p>
        </div>
      ) : null}

      <ul className="grid gap-3 md:grid-cols-2 lg:grid-cols-3 lg:gap-4">
        {visible.map((project, index) => (
          <li key={project.id} className="sf-rise" style={{ animationDelay: `${0.2 + 0.07 * Math.min(index, 8)}s` }}>
            <Link to={`/projets/${project.id}`} aria-label={T.openProject(project.title)} className="sf-card flex h-full flex-col gap-3 rounded-[1.875rem] p-2 pb-4">
              <span className="relative grid h-44 place-items-center overflow-hidden rounded-3xl bg-white/45 lg:h-52">
                <CreationCover creationId={project.coverCreationId} className="h-[92%] w-[86%] object-contain" />
                <StatusPill status={project.status} className="absolute top-2.5 left-2.5" />
              </span>
              <span className="flex items-end justify-between gap-3 px-2.5">
                <span className="flex min-w-0 flex-col gap-1">
                  <span className="text-[1.3125rem] leading-[1.1] font-semibold tracking-[-0.03em]">{project.title}</span>
                  <span className="text-sm text-[var(--sf-soft)]">
                    {project.clientName || T.noClient} · {T.variants(project.variantCount)}
                  </span>
                  <span className="text-[0.8125rem] text-[var(--sf-muted)]">{STATUS_NEXT[project.status]}</span>
                </span>
                <span aria-hidden className="grid size-11.5 shrink-0 place-items-center rounded-2xl bg-black/[0.06]">
                  <ArrowUpRight size={18} />
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </AccountScreen>
  );
}
