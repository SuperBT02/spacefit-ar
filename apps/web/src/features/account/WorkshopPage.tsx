import { Clock, Lock, ShieldCheck, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { AccountScreen } from './components/AccountScreen';
import { PrimaryAction } from './components/PrimaryAction';
import { StepHeader } from './components/StepHeader';
import { ACCOUNT_TEXT as T } from './messages';
import { routeAfterSignIn } from './reprise';
import { useSessionStore } from './sessionStore';

/**
 * Où en est le compte quand aucun atelier n'est utilisable. Pendant la phase de test, un
 * atelier n'est créé et activé que par l'administrateur de la plateforme : cet écran n'offre
 * donc rien à créer, il dit ce qui manque.
 */
export function WorkshopPage() {
  const navigate = useNavigate();
  const status = useSessionStore((state) => state.status);
  const organizations = useSessionStore((state) => state.allOrganizations);
  const admin = useSessionStore((state) => state.admin);
  const refresh = useSessionStore((state) => state.refresh);
  const signOut = useSessionStore((state) => state.signOut);
  const [busy, setBusy] = useState(false);

  if (status === 'signed-out') return <Navigate to="/connexion" replace />;
  if (organizations.some((organization) => organization.status === 'active')) return <Navigate to="/atelier/creations" replace />;

  const waiting = organizations.find((organization) => organization.status === 'pending');
  const frozen = organizations.find((organization) => organization.status === 'suspended');
  const view: { icon: LucideIcon; title: readonly [string, string]; intro: string } = waiting
    ? { icon: Clock, title: T.pendingTitle, intro: T.pendingIntro(waiting.name) }
    : frozen
      ? { icon: Lock, title: T.suspendedTitle, intro: T.suspendedIntro(frozen.name) }
      : { icon: Lock, title: T.noWorkshopTitle, intro: T.noWorkshopIntro };
  const Icon = view.icon;

  const check = async () => {
    setBusy(true);
    try {
      navigate(await routeAfterSignIn(await refresh(), useSessionStore.getState().admin), { replace: true });
    } catch {
      // L'API n'a pas répondu : l'écran reste, le bouton peut être repris.
    } finally {
      setBusy(false);
    }
  };

  return (
    <AccountScreen>
      <StepHeader current={2} total={2} closeTo="/" />
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void check();
        }}
        className="flex flex-1 flex-col gap-4 pt-2"
      >
        <span aria-hidden className="sf-glass-dark sf-rise grid size-14 place-items-center rounded-3xl">
          <Icon size={22} />
        </span>
        <div className="flex flex-col gap-2">
          <h1 className="sf-title text-[2rem]">
            <span>{view.title[0]}</span>
            <span>{view.title[1]}</span>
          </h1>
          <p role="status" className="text-sm leading-normal text-[var(--sf-soft)]">
            {view.intro}
          </p>
        </div>

        <div className="sf-glass sf-rise flex items-center gap-3 rounded-3xl px-4 py-3.5" style={{ animationDelay: '0.3s' }}>
          <span aria-hidden className="sf-glass-dark grid size-10.5 shrink-0 place-items-center rounded-full">
            <ShieldCheck size={18} />
          </span>
          <span className="text-[0.8125rem] leading-snug text-[var(--sf-soft)]">{waiting || frozen ? T.workshopPrivacy : T.clientHint}</span>
        </div>

        <div className="flex-1" />
        {admin === 'none' ? null : (
          <Link to="/admin" className="inline-flex min-h-11 items-center self-center text-sm font-medium underline underline-offset-4">
            {T.openAdmin}
          </Link>
        )}
        <PrimaryAction busy={busy}>{busy ? T.checking : T.checkAgain}</PrimaryAction>
        <button
          type="button"
          onClick={() => void signOut().then(() => navigate('/connexion', { replace: true }))}
          className="inline-flex min-h-11 items-center self-center text-[0.8125rem] font-medium underline underline-offset-4"
        >
          {T.useAnotherAddress}
        </button>
      </form>
    </AccountScreen>
  );
}
