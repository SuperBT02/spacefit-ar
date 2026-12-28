import type { ProjectSummary } from '@spacefit/contracts';
import { ArrowUpRight, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useSyncStore } from '@/features/account/syncStore';
import { addVariant, listProjects } from '@/features/projects/api';
import { projectError } from '@/features/projects/messages';
import { errorCode } from '@/features/projects/useProject';
import { ASSET_TEXT as T } from '../messages';

interface ProjectPickerProps {
  orgId: string;
  creationId: string;
  label: string;
  /** Attend que la création soit enregistrée avant de la rattacher. */
  flush: () => Promise<void>;
}

/** Rattache la création du fichier importé à un projet client, comme nouvelle variante. */
export function ProjectPicker({ orgId, creationId, label, flush }: ProjectPickerProps) {
  const navigate = useNavigate();
  const runSync = useSyncStore((state) => state.run);
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listProjects(orgId).then(
      (loaded) => !cancelled && setProjects(loaded.filter((project) => project.status !== 'in_production')),
      (cause: unknown) => !cancelled && setError(projectError(errorCode(cause))),
    );
    return () => {
      cancelled = true;
    };
  }, [orgId]);

  const add = async (projectId: string): Promise<void> => {
    setBusy(projectId);
    setError(null);
    try {
      // La variante désigne une création de l'atelier : elle doit y être arrivée avant.
      await flush();
      await runSync(orgId);
      await addVariant(orgId, projectId, { label: label.slice(0, 80), creationId });
      navigate(`/projets/${projectId}`);
    } catch (cause) {
      setError(projectError(errorCode(cause)));
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-2.5">
      <h2 className="text-[1.1875rem] font-semibold tracking-[-0.03em]">{T.pickProject}</h2>
      {projects === null && !error ? (
        <p role="status" className="text-sm text-[var(--sf-muted)]">
          {T.loading}
        </p>
      ) : null}
      {projects?.length === 0 ? <p className="text-sm text-[var(--sf-soft)]">{T.noProject}</p> : null}
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
        {projects?.map((project) => (
          <li key={project.id}>
            <button type="button" disabled={busy !== null} onClick={() => void add(project.id)} className="sf-card flex min-h-13 w-full items-center justify-between gap-3 rounded-2xl px-3.5 text-left disabled:opacity-60">
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-[0.9375rem] font-semibold tracking-tight">{project.title}</span>
                <span className="text-xs text-[var(--sf-soft)]">{project.clientName || '—'}</span>
              </span>
              <span className="shrink-0 text-[0.8125rem] font-medium">{busy === project.id ? T.adding : <ArrowUpRight size={17} aria-hidden />}</span>
            </button>
          </li>
        ))}
      </ul>
      <Link to="/projets/nouveau" className="inline-flex min-h-11 items-center gap-2 self-start text-sm font-medium underline underline-offset-4">
        <Plus size={16} aria-hidden />
        {T.newProject}
      </Link>
      <p role="alert" className="text-sm font-medium text-[var(--sf-signal)]">
        {error ?? ''}
      </p>
    </div>
  );
}
