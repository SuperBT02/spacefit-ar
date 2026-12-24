import { createOrganizationRequestSchema } from '@spacefit/contracts';
import { Link2, ShieldCheck, Store } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { ApiRequestError, createOrganization } from './api';
import { AccountScreen } from './components/AccountScreen';
import { PrimaryAction } from './components/PrimaryAction';
import { StepHeader } from './components/StepHeader';
import { ACCOUNT_TEXT as T, accountError, type AccountErrorKey } from './messages';
import { routeAfterSignIn } from './reprise';
import { useSessionStore } from './sessionStore';
import { toWorkshopSlug } from './slug';

const FIELD = 'acct-glass acct-rise flex min-h-15 items-center gap-2.5 rounded-full px-2';
const ICON = 'grid size-11 shrink-0 place-items-center rounded-full bg-white/70';
const INPUT = 'h-11 min-w-0 flex-1 rounded-full bg-transparent pr-3 text-[0.9375rem] font-medium placeholder:font-normal placeholder:text-[var(--acct-muted)]';

/** Deuxième étape : l'artisan nomme son atelier (son organisation) et choisit son adresse. */
export function WorkshopPage() {
  const navigate = useNavigate();
  const status = useSessionStore((state) => state.status);
  const refresh = useSessionStore((state) => state.refresh);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AccountErrorKey | null>(null);

  if (status === 'signed-out') return <Navigate to="/connexion" replace />;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const input = createOrganizationRequestSchema.safeParse({ name, slug });
    if (!input.success) {
      return setError(input.error.issues.some((issue) => issue.path[0] === 'name') ? 'name_invalid' : 'slug_invalid');
    }
    setBusy(true);
    setError(null);
    try {
      await createOrganization(input.data);
      navigate(await routeAfterSignIn(await refresh()), { replace: true });
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.code : 'internal');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AccountScreen>
      <StepHeader current={2} total={3} closeTo="/" />
      <form onSubmit={(event) => void submit(event)} className="flex flex-1 flex-col gap-4 pt-2" noValidate>
        <div className="flex flex-col gap-2">
          <h1 className="acct-title text-[2rem]">
            <span>{T.workshopTitle[0]}</span>
            <span>{T.workshopTitle[1]}</span>
          </h1>
          <p className="text-sm leading-normal text-[var(--acct-muted)]">{T.workshopIntro}</p>
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor="acct-org-name" className="pl-1.5 text-[0.8125rem] font-semibold text-[var(--acct-soft)]">
            {T.workshopName}
          </label>
          <div className={FIELD} style={{ animationDelay: '0.15s' }}>
            <span aria-hidden className={ICON}>
              <Store size={18} />
            </span>
            <input
              id="acct-org-name"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (!slugEdited) setSlug(toWorkshopSlug(event.target.value));
              }}
              placeholder={T.workshopNamePlaceholder}
              aria-invalid={error === 'name_invalid'}
              autoComplete="organization"
              maxLength={80}
              className={INPUT}
            />
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor="acct-org-slug" className="pl-1.5 text-[0.8125rem] font-semibold text-[var(--acct-soft)]">
            {T.workshopSlug}
          </label>
          <div className={FIELD} style={{ animationDelay: '0.25s' }}>
            <span aria-hidden className={ICON}>
              <Link2 size={18} />
            </span>
            <input
              id="acct-org-slug"
              value={slug}
              onChange={(event) => {
                setSlugEdited(true);
                setSlug(event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''));
              }}
              aria-invalid={error === 'slug_invalid' || error === 'slug_taken'}
              aria-describedby="acct-org-slug-hint"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={40}
              className={INPUT}
            />
          </div>
          <p id="acct-org-slug-hint" className="pl-1.5 text-[0.8125rem] text-[var(--acct-muted)]">
            {T.workshopSlugHint}
          </p>
        </div>

        <p role="alert" className="min-h-5 px-1.5 text-sm font-medium text-[var(--acct-signal)]">
          {error ? accountError(error) : ''}
        </p>

        <div className="acct-glass acct-rise flex items-center gap-3 rounded-3xl px-4 py-3.5" style={{ animationDelay: '0.35s' }}>
          <span aria-hidden className="acct-glass-dark grid size-10.5 shrink-0 place-items-center rounded-full">
            <ShieldCheck size={18} />
          </span>
          <span className="text-[0.8125rem] leading-snug text-[var(--acct-soft)]">{T.workshopPrivacy}</span>
        </div>

        <div className="flex-1" />
        <PrimaryAction busy={busy}>{busy ? T.creating : T.createWorkshop}</PrimaryAction>
      </form>
    </AccountScreen>
  );
}
