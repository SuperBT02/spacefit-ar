import type { ProjectDetail, Variant, VersionSummary } from '@spacefit/contracts';
import { Check, Clock, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { shortDate, shortHash } from '../format';
import { PROJECT_TEXT as T } from '../messages';
import { Panel } from './Panel';

interface VersionsPanelProps {
  project: ProjectDetail;
  variant: Variant;
}

const TAG = 'inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold whitespace-nowrap';

/** Ce qu'est devenue une version : approuvée, à reprendre, en attente, ou remplacée. */
function versionState(project: ProjectDetail, variant: Variant, version: VersionSummary): ReactNode {
  const decision = project.approvals.find((approval) => approval.versionId === version.id);
  if (version.id === project.approvedVersionId && decision) {
    return (
      <span className={cn(TAG, 'sf-glass-dark')}>
        <Check size={13} strokeWidth={2.2} aria-hidden />
        {T.versionApproved(shortDate(decision.decidedAt))}
      </span>
    );
  }
  if (decision?.decision === 'changes_requested') {
    return (
      <span className={cn(TAG, 'bg-white/88 text-[var(--sf-signal)]')}>
        <TriangleAlert size={13} strokeWidth={2.2} aria-hidden />
        {T.versionChanges}
      </span>
    );
  }
  if (variant.versions[0]?.id === version.id) {
    return (
      <span className={cn(TAG, 'bg-white/88')}>
        <Clock size={13} strokeWidth={2.2} aria-hidden />
        {T.versionShared}
      </span>
    );
  }
  return <span className={cn(TAG, 'bg-white/88')}>{T.versionReplaced}</span>;
}

/** Les versions figées d'une variante (EF-03) : numéro, date, empreinte, et ce que le client en a dit. */
export function VersionsPanel({ project, variant }: VersionsPanelProps) {
  return (
    <Panel title={T.versionsTitle(variant.label)} delay={0.5}>
      <p className="max-w-155 text-sm leading-normal text-[var(--sf-soft)]">{T.versionsRule}</p>
      {variant.versions.length === 0 ? <p className="text-sm text-[var(--sf-muted)]">{T.noVersions}</p> : null}
      <ol className="m-0 flex list-none flex-col gap-1 p-0">
        {variant.versions.map((version) => {
          const current = version.id === project.approvedVersionId || (project.approvedVersionId === null && variant.versions[0]?.id === version.id);
          return (
            <li key={version.id} className={cn('flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[1.125rem] px-3.5 py-3', current && 'bg-white/60')}>
              <span className={cn('grid size-11 shrink-0 place-items-center rounded-[0.875rem] text-[0.9375rem] font-semibold', current ? 'sf-glass-dark' : 'bg-black/[0.06]')}>v{version.number}</span>
              <span className="flex min-w-0 flex-[1_1_13.75rem] flex-col gap-0.5">
                <span className="text-[0.9375rem] font-medium">{version.note || (version.number === 1 ? T.firstVersion : T.versionLine(version.number))}</span>
                <span className="text-xs text-[var(--sf-muted)]" title={version.sha256}>
                  {T.frozenOn(shortDate(version.createdAt), shortHash(version.sha256))}
                </span>
              </span>
              {versionState(project, variant, version)}
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}
