import { ChevronLeft } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { AccountScreen } from '@/features/account/components/AccountScreen';
import { PrimaryAction } from '@/features/account/components/PrimaryAction';
import { useSessionStore } from '@/features/account/sessionStore';
import { createProject } from './api';
import { SpaceFields } from './components/SpaceFields';
import { PROJECT_TEXT as T, projectError } from './messages';
import { readSpaceDraft, spaceDraftOf, type SpaceDraft } from './spaceDraft';
import { errorCode, type ProjectErrorCode } from './useProject';

const FIELD = 'sf-glass min-h-15 w-full rounded-full px-5 text-[0.9375rem] placeholder:text-[var(--sf-muted)]';

/** Création d'un projet : son nom, son client, l'emplacement et la porte d'accès (EF-01). */
export function NewProjectPage() {
  const navigate = useNavigate();
  const sessionStatus = useSessionStore((state) => state.status);
  const orgId = useSessionStore((state) => state.organizations[0]?.id);
  const [title, setTitle] = useState('');
  const [clientName, setClientName] = useState('');
  const [draft, setDraft] = useState<SpaceDraft>(() => spaceDraftOf(null, null));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ProjectErrorCode | null>(null);

  if (sessionStatus === 'signed-out') return <Navigate to="/connexion" replace />;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const measures = readSpaceDraft(draft);
    if (!orgId || !measures || title.trim() === '') return setError('invalid_request');
    setBusy(true);
    setError(null);
    try {
      const project = await createProject(orgId, { title, clientName, ...measures });
      navigate(`/projets/${project.id}`, { replace: true });
    } catch (cause) {
      setError(errorCode(cause));
      setBusy(false);
    }
  };

  return (
    <AccountScreen layout="page" className="lg:max-w-3xl">
      <Link to="/projets" className="inline-flex min-h-11 items-center gap-1.5 self-start text-sm font-medium">
        <ChevronLeft size={16} aria-hidden />
        {T.back}
      </Link>
      <h1 className="sf-title text-[2.125rem] lg:text-[3.5rem]">
        <span>{T.newTitle[0]}</span>
        <span>
          {T.newTitle[1]}
          <span aria-hidden className="sf-star">
            *
          </span>
        </span>
      </h1>
      <p className="max-w-xl text-sm leading-normal text-[var(--sf-soft)]">{T.newIntro}</p>

      <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-4" noValidate>
        <div className="grid gap-3 md:grid-cols-2">
          <input value={title} onChange={(event) => setTitle(event.target.value)} aria-label={T.fieldTitle} placeholder={T.fieldTitlePlaceholder} maxLength={120} required className={FIELD} />
          <input value={clientName} onChange={(event) => setClientName(event.target.value)} aria-label={T.fieldClient} placeholder={T.fieldClientPlaceholder} maxLength={120} autoComplete="off" className={FIELD} />
        </div>
        <div className="sf-glass sf-rise flex flex-col gap-3 rounded-[2rem] p-5" style={{ animationDelay: '0.2s' }}>
          <SpaceFields draft={draft} onChange={(key, value) => setDraft((current) => ({ ...current, [key]: value }))} />
          <p className="text-[0.8125rem] text-[var(--sf-muted)]">{T.optional}</p>
        </div>
        <p role="alert" className="min-h-5 text-sm font-medium text-[var(--sf-signal)]">
          {error ? projectError(error) : ''}
        </p>
        <div className="lg:max-w-sm">
          <PrimaryAction busy={busy} disabled={title.trim() === ''}>
            {busy ? T.creating : T.create}
          </PrimaryAction>
        </div>
      </form>
    </AccountScreen>
  );
}
