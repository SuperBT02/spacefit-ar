import type { Brand, Decision, GuestProject } from '@spacefit/contracts';
import { useCallback, useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { ApiRequestError } from '@/features/account/api';
import { AccountScreen } from '@/features/account/components/AccountScreen';
import { useSessionStore } from '@/features/account/sessionStore';
import { announceGuestProject } from '@/features/assets/assetSource';
import { GuestGuide } from '@/features/guide/GuestGuide';
import { addGuestComment, getGuestProject, sendDecision } from '@/features/projects/api';
import { brandStyle } from '@/features/showcase/brand';
import { ClientAccess } from './ClientAccess';
import { ClientDecision } from './ClientDecision';
import { ClientFurniture } from './ClientFurniture';
import { CLIENT_TEXT as T, clientError } from './messages';
import { shownVariants } from './shared';

type Load = { state: 'loading' } | { state: 'closed' } | { state: 'error' } | { state: 'ready'; project: GuestProject };
type View = 'furniture' | 'decision' | { done: Decision; number: number };

function Message({ title, brand, children }: { title: readonly [string, string]; brand?: Brand; children: React.ReactNode }) {
  return (
    <AccountScreen {...(brand ? { style: brandStyle(brand) } : {})}>
      <h1 className="sf-title pt-6 text-[2.375rem]">
        <span>{title[0]}</span>
        <span>
          {title[1]}
          <span aria-hidden className="sf-brand-star">
            *
          </span>
        </span>
      </h1>
      {children}
    </AccountScreen>
  );
}

const LINK = 'sf-glass-dark inline-flex min-h-14 items-center justify-center self-start rounded-full px-7 text-base font-medium';

/**
 * Page du client final : il entre avec un code reçu par e-mail, compare les variantes, vérifie que
 * ça passe, voit le meuble chez lui, puis approuve une version ou demande un changement.
 * Un lien expiré, retiré ou ouvert avec une autre adresse n'affiche aucune donnée (EF-04).
 */
export function ClientProjectPage() {
  const { projectId = '' } = useParams();
  const [params] = useSearchParams();
  // Un meuble importé se lit par l'accès invité de CE projet.
  useEffect(() => announceGuestProject(projectId), [projectId]);
  const status = useSessionStore((state) => state.status);
  const email = useSessionStore((state) => state.email);
  const signOut = useSessionStore((state) => state.signOut);
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [view, setView] = useState<View>('furniture');
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    try {
      setLoad({ state: 'ready', project: await getGuestProject(projectId) });
    } catch (cause) {
      setLoad({ state: cause instanceof ApiRequestError && cause.code === 'not_found' ? 'closed' : 'error' });
    }
  }, [projectId]);

  useEffect(() => {
    if (status !== 'signed-in') return;
    setLoad({ state: 'loading' });
    void refresh();
  }, [status, refresh]);

  if (status === 'loading') return <div className="sf-scene" role="status" aria-label={T.loading} />;
  if (status === 'signed-out') return <ClientAccess invitedEmail={params.get('e')} />;

  if (load.state === 'loading') {
    return (
      <AccountScreen>
        <p role="status" className="pt-6 text-sm text-[var(--sf-muted)]">
          {T.loading}
        </p>
      </AccountScreen>
    );
  }
  if (load.state === 'closed') {
    return (
      <Message title={T.closedTitle}>
        <p className="text-[0.9375rem] leading-normal text-[var(--sf-soft)]">{T.closedDetail(email ?? '')}</p>
        <button type="button" onClick={() => void signOut()} className={LINK}>
          {T.otherEmail}
        </button>
      </Message>
    );
  }
  if (load.state === 'error') {
    return (
      <AccountScreen>
        <p role="alert" className="pt-6 text-[0.9375rem] leading-normal text-[var(--sf-signal)]">
          {T.loadError}
        </p>
        <button type="button" onClick={() => void refresh()} className={LINK}>
          {T.retry}
        </button>
      </AccountScreen>
    );
  }

  const { project } = load;
  const variants = shownVariants(project);
  const selected = variants.find((variant) => variant.id === selectedId) ?? variants.find((variant) => variant.version.id === project.project.approvedVersionId) ?? variants[0];

  if (!selected) {
    return (
      <AccountScreen style={brandStyle(project.organization.brand)}>
        <p className="pt-6 text-lg font-semibold tracking-tight">{project.project.title}</p>
        <p className="text-[0.9375rem] leading-normal text-[var(--sf-soft)]">{T.nothingShared}</p>
      </AccountScreen>
    );
  }

  if (typeof view === 'object') {
    const approved = view.done === 'approved';
    return (
      <Message title={approved ? T.doneApproved : T.doneChanges} brand={project.organization.brand}>
        <p role="status" className="text-[0.9375rem] leading-normal text-[var(--sf-soft)]">
          {approved ? T.doneApprovedDetail(view.number) : T.doneChangesDetail}
        </p>
        <button type="button" onClick={() => setView('furniture')} className={LINK}>
          {T.backToProject}
        </button>
      </Message>
    );
  }

  const decide = async (decision: Decision, comment: string): Promise<string | null> => {
    setError('');
    try {
      await sendDecision(projectId, { versionId: selected.version.id, decision, comment });
      await refresh();
      setView({ done: decision, number: selected.version.number });
      return null;
    } catch (cause) {
      const code = cause instanceof ApiRequestError ? cause.code : 'generic';
      if (code === 'not_found') setLoad({ state: 'closed' });
      else setError(clientError(code));
      return code;
    }
  };

  const comment = async (body: string): Promise<boolean> => {
    try {
      await addGuestComment(projectId, { body, versionId: selected.version.id });
      await refresh();
      return true;
    } catch {
      return false;
    }
  };

  return view === 'decision' ? (
    <ClientDecision project={project} selected={selected} onBack={() => setView('furniture')} onDecide={decide} error={error} />
  ) : (
    <>
      <ClientFurniture project={project} variants={variants} selected={selected} onSelect={setSelectedId} onAnswer={() => setView('decision')} onComment={comment} />
      {/* Première ouverture : une carte dit au client ce qu'il peut faire, une seule fois. */}
      <GuestGuide projectId={projectId} />
    </>
  );
}
