import { Check, ChevronLeft } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
import { formatDimensions } from '@spacefit/core/units';
import { AccountScreen } from '@/features/account/components/AccountScreen';
import { PrimaryAction } from '@/features/account/components/PrimaryAction';
import { useSessionStore } from '@/features/account/sessionStore';
import { usePrefsStore } from '@/stores/prefsStore';
import { confirmSurvey } from './api';
import { LengthField } from './components/LengthField';
import { VerdictPill } from './components/VerdictPill';
import { fromField, shortDate, toField } from './format';
import { PROJECT_TEXT as T, projectError } from './messages';
import { readSpaceDraft, spaceDraftOf, type SpaceDraft, type SpaceDraftKey } from './spaceDraft';
import { errorCode, useProject, type ProjectErrorCode } from './useProject';
import { projectVerdict } from './verdict';

const ROWS: ReadonlyArray<{ key: SpaceDraftKey; label: string }> = [
  { key: 'spaceWidth', label: T.surveySpaceWidth },
  { key: 'spaceHeight', label: T.surveySpaceHeight },
  { key: 'spaceDepth', label: T.surveySpaceDepth },
  { key: 'doorWidth', label: T.surveyDoorWidth },
  { key: 'doorHeight', label: T.surveyDoorHeight },
];

/** Écart entre la cote relevée et la cote prévue, en clair. */
function gap(planned: string, measured: string): { text: string; alert: boolean } | null {
  const before = fromField(planned);
  const after = fromField(measured);
  if (typeof before !== 'number' || typeof after !== 'number') return null;
  const delta = Math.round((after - before) * 1000) / 10;
  if (delta === 0) return { text: T.conform, alert: false };
  return { text: `${delta > 0 ? '+' : '−'}${String(Math.abs(delta)).replace('.', ',')} cm`, alert: true };
}

/**
 * Relevé sur place (EF-06) : l'artisan confirme les cotes au mètre, chez le client, sur la version
 * approuvée. Le verdict se recalcule à chaque saisie ; si le meuble ne passe plus, rien n'est confirmé.
 */
export function SurveyPage() {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const unit = usePrefsStore((state) => state.unit);
  const sessionStatus = useSessionStore((state) => state.status);
  const orgId = useSessionStore((state) => state.organizations[0]?.id);
  const { project, loadError } = useProject(orgId, projectId);
  const [draft, setDraft] = useState<SpaceDraft | null>(null);
  const [onSite, setOnSite] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ProjectErrorCode | null>(null);

  useEffect(() => {
    if (project) setDraft((current) => current ?? spaceDraftOf(project.space, project.door));
  }, [project]);

  if (sessionStatus === 'signed-out') return <Navigate to="/connexion" replace />;

  const back = `/projets/${projectId ?? ''}`;
  const variant = project?.variants.find((candidate) => candidate.versions.some((version) => version.id === project.approvedVersionId));
  const version = variant?.versions.find((candidate) => candidate.id === project?.approvedVersionId);
  const approval = project?.approvals.find((entry) => entry.versionId === version?.id && entry.decision === 'approved');
  const planned = project ? spaceDraftOf(project.space, project.door) : null;
  const measures = draft ? readSpaceDraft(draft) : null;
  const verdict = version && measures ? projectVerdict(version.dimensions, measures.space, measures.door, unit) : null;
  const blocked = verdict?.status === 'no';

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!orgId || !project || !measures || blocked || !onSite) return;
    setBusy(true);
    setError(null);
    try {
      await confirmSurvey(orgId, project.id, measures);
      navigate(back, { replace: true });
    } catch (cause) {
      setError(errorCode(cause));
      setBusy(false);
    }
  };

  return (
    <AccountScreen layout="page" className="lg:max-w-2xl">
      <div className="flex items-center justify-between">
        <Link to={back} aria-label={T.backToProject} className="sf-glass grid size-11.5 place-items-center rounded-2xl">
          <ChevronLeft size={20} aria-hidden />
        </Link>
        <span className="text-sm font-medium text-[var(--sf-soft)]">{project?.title ?? ''}</span>
        <span aria-hidden className="size-11.5" />
      </div>
      <h1 className="sf-title text-[2.125rem] lg:text-[3rem]">
        <span>
          {T.surveyTitle}
          <span aria-hidden className="sf-star">
            *
          </span>
        </span>
      </h1>

      {loadError ? (
        <p role="alert" className="text-sm font-medium text-[var(--sf-signal)]">
          {projectError(loadError)}
        </p>
      ) : null}
      {project && !version ? <p className="text-sm leading-normal text-[var(--sf-soft)]">{T.surveyNeedsApproval}</p> : null}

      {project && variant && version && draft && planned ? (
        <form onSubmit={(event) => void submit(event)} className="flex flex-1 flex-col gap-3" noValidate>
          <p className="text-[0.8125rem] leading-normal text-[var(--sf-soft)]">{T.surveyIntro(version.number, variant.label, approval ? shortDate(approval.decidedAt) : '')}</p>
          <div className="sf-glass sf-rise flex flex-col gap-1.5 rounded-[1.625rem] p-2" style={{ animationDelay: '0.15s' }}>
            {ROWS.map(({ key, label }) => {
              const difference = gap(planned[key], draft[key]);
              return (
                <LengthField
                  key={key}
                  label={label}
                  value={draft[key]}
                  onChange={(value) => setDraft((current) => (current ? { ...current, [key]: value } : current))}
                  hint={planned[key] === '' ? T.notPlanned : T.planned(`${toField(fromField(planned[key]) ?? null)} cm`)}
                  {...(difference ? { aside: difference.text, asideAlert: difference.alert } : {})}
                />
              );
            })}
          </div>
          {verdict ? (
            <div role="status" className="sf-card sf-rise flex flex-col gap-1.5 rounded-[1.25rem] px-3.5 py-3" style={{ animationDelay: '0.25s' }}>
              <VerdictPill verdict={blocked || verdict.status === 'tight' ? verdict : { ...verdict, label: T.surveyStillFits }} className="self-start" />
              <span className="text-[0.8125rem] leading-normal text-[var(--sf-soft)]">
                {T.surveyFurniture(formatDimensions(version.dimensions, unit))} {blocked ? T.surveyBlocked : verdict.detail}
              </span>
            </div>
          ) : null}
          <p role="alert" className="min-h-5 text-sm font-medium text-[var(--sf-signal)]">
            {error ? projectError(error) : ''}
          </p>
          <label className="mt-auto flex min-h-11 items-center gap-2.5 text-[0.8125rem] leading-snug">
            <input type="checkbox" checked={onSite} onChange={(event) => setOnSite(event.target.checked)} className="size-5.5 shrink-0 accent-[var(--sf-ink)]" />
            <span>{T.surveyOnSite}</span>
          </label>
          <PrimaryAction busy={busy} disabled={!measures || blocked || !onSite}>
            <Check size={19} aria-hidden className="mr-2.5" />
            {busy ? T.surveyConfirming : T.surveyConfirm}
          </PrimaryAction>
          <Link to={`/studio?id=${encodeURIComponent(variant.creationId)}`} className="inline-flex min-h-11 items-center self-center text-center text-[0.8125rem] font-medium underline underline-offset-4">
            {T.surveyNewVersion}
          </Link>
        </form>
      ) : null}
    </AccountScreen>
  );
}
