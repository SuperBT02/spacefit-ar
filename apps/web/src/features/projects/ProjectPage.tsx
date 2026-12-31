import type { ProjectDetail } from '@spacefit/contracts';
import { ChevronLeft, Ruler } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router';
import { AccountScreen } from '@/features/account/components/AccountScreen';
import { WorkshopNav } from '@/features/account/components/WorkshopNav';
import { useSessionStore } from '@/features/account/sessionStore';
import { useSyncStore } from '@/features/account/syncStore';
import { addComment } from './api';
import { CommentThread } from './components/CommentThread';
import { GuestsPanel } from './components/GuestsPanel';
import { Panel } from './components/Panel';
import { ProductionPanel } from './components/ProductionPanel';
import { ProgressSteps } from './components/ProgressSteps';
import { SpacePanel } from './components/SpacePanel';
import { VariantsSection } from './components/VariantsSection';
import { VersionsPanel } from './components/VersionsPanel';
import { VersionRenders } from '@/features/render/VersionRenders';
import { dateTime, longDate, shortDate } from './format';
import { PROJECT_TEXT as T, projectError } from './messages';
import { errorCode, useProject, type ProjectErrorCode } from './useProject';

/** Précision affichée sous chacune des cinq étapes. */
function stepDetails(project: ProjectDetail): string[] {
  const versions = project.variants.flatMap((variant) => variant.versions);
  const lastShared = versions.reduce<(typeof versions)[number] | undefined>((latest, version) => (!latest || version.createdAt > latest.createdAt ? version : latest), undefined);
  const approval = project.approvals.find((entry) => entry.versionId === project.approvedVersionId && entry.decision === 'approved');
  return [
    shortDate(project.createdAt),
    lastShared ? `${T.versionLine(lastShared.number)}, le ${shortDate(lastShared.createdAt)}` : 'à partager',
    approval ? dateTime(approval.decidedAt) : project.status === 'changes_requested' ? 'changement demandé' : 'par le client',
    project.survey ? shortDate(project.survey.confirmedAt) : 'à faire par l’atelier',
    project.productionStartedAt ? shortDate(project.productionStartedAt) : 'après le relevé',
  ];
}

/** Un projet client : variantes, versions figées, échanges, accès du client, relevé et fabrication. */
export function ProjectPage() {
  const { projectId } = useParams();
  const sessionStatus = useSessionStore((state) => state.status);
  const orgId = useSessionStore((state) => state.organizations[0]?.id);
  const runSync = useSyncStore((state) => state.run);
  const { project, loadError, setProject, reload } = useProject(orgId, projectId);
  const [error, setError] = useState<ProjectErrorCode | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  // Une création retouchée dans le Studio doit être dans l'atelier avant d'être figée.
  useEffect(() => {
    if (orgId) void runSync(orgId);
  }, [orgId, runSync]);

  const run = useCallback(
    async (action: () => Promise<ProjectDetail | void>): Promise<boolean> => {
      setError(null);
      try {
        const result = await action();
        if (result) setProject(result);
        else await reload();
        return true;
      } catch (cause) {
        setError(errorCode(cause));
        return false;
      }
    },
    [reload, setProject],
  );

  if (sessionStatus === 'signed-out') return <Navigate to="/connexion" replace />;

  const variant = project?.variants.find((candidate) => candidate.id === selected) ?? project?.variants.find((candidate) => candidate.versions.some((version) => version.id === project.approvedVersionId)) ?? project?.variants[0];
  const numbers = new Map(project?.variants.flatMap((candidate) => candidate.versions.map((version) => [version.id, version.number] as const)));

  return (
    <AccountScreen layout="page" className="pb-28 lg:gap-7 lg:pb-12">
      <WorkshopNav current="projects" />
      <Link to="/projets" className="inline-flex min-h-11 items-center gap-1.5 self-start text-sm font-medium">
        <ChevronLeft size={16} aria-hidden />
        {T.back}
      </Link>

      {loadError ? (
        <p role="alert" className="text-sm font-medium text-[var(--sf-signal)]">
          {projectError(loadError)}
        </p>
      ) : null}
      {!project && !loadError ? (
        <p role="status" className="text-sm text-[var(--sf-muted)]">
          {T.loading}
        </p>
      ) : null}

      {project && orgId ? (
        <>
          <div className="-mt-2 flex flex-wrap items-end justify-between gap-5">
            <div className="flex min-w-0 flex-col gap-3">
              <h1 className="sf-display text-[2.375rem] lg:text-[clamp(2.5rem,5vw,4.25rem)]">
                <span>
                  {project.title}
                  <span aria-hidden className="sf-star">
                    *
                  </span>
                </span>
              </h1>
              <span className="text-[0.9375rem] text-[var(--sf-soft)]">
                {project.clientName || T.noClient} · {T.createdOn(longDate(project.createdAt))}
              </span>
            </div>
            {project.status === 'approved' ? (
              <Link to={`/projets/${project.id}/releve`} className="sf-glass-dark sf-rise relative inline-flex min-h-15 items-center gap-2.5 overflow-hidden rounded-full px-7 text-base font-medium">
                <span aria-hidden className="sf-sheen" />
                <Ruler size={19} aria-hidden />
                {T.doSurvey}
              </Link>
            ) : null}
          </div>

          <ProgressSteps status={project.status} details={stepDetails(project)} />

          <p role="alert" className="min-h-5 text-sm font-medium text-[var(--sf-signal)]">
            {error ? projectError(error) : ''}
          </p>

          <div className="flex flex-wrap items-start gap-6">
            <div className="flex min-w-0 flex-[999_1_38rem] flex-col gap-5">
              <VariantsSection orgId={orgId} project={project} run={run} selectedId={variant?.id ?? null} onSelect={setSelected} />
              {variant ? <VersionsPanel project={project} variant={variant} /> : null}
              {variant?.versions[0] ? <VersionRenders orgId={orgId} version={variant.versions[0]} /> : null}
              <Panel title={T.commentsTitle} delay={0.58}>
                <CommentThread
                  comments={project.comments}
                  viewer="member"
                  versionNumber={(versionId) => numbers.get(versionId)}
                  texts={{ empty: T.noComments, placeholder: T.commentPlaceholder, send: T.send, you: T.you, onVersion: T.onVersion }}
                  onSend={(body) => run(async () => void (await addComment(orgId, project.id, { body, versionId: variant?.versions[0]?.id ?? null })))}
                />
              </Panel>
            </div>
            <aside className="flex min-w-0 flex-[1_1_22rem] flex-col gap-4 lg:max-w-115">
              <SpacePanel orgId={orgId} project={project} run={run} />
              <GuestsPanel orgId={orgId} project={project} run={run} />
              <ProductionPanel orgId={orgId} project={project} run={run} />
            </aside>
          </div>
        </>
      ) : null}
    </AccountScreen>
  );
}
