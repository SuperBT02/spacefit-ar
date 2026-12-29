import { ArrowUpRight, Mail } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import heroChair from '@/features/catalog/thumbnails/fauteuil-coque.webp';
import { ApiRequestError, recordActivity } from './api';
import { AccountScreen } from './components/AccountScreen';
import { CodeField } from './components/CodeField';
import { PrimaryAction } from './components/PrimaryAction';
import { StepHeader } from './components/StepHeader';
import { ACCOUNT_TEXT as T, accountError, type AccountErrorKey } from './messages';
import { routeAfterSignIn } from './reprise';
import { useSessionStore } from './sessionStore';
import { getSupabase } from './supabase';

const RESEND_DELAY_S = 60;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Connexion sans mot de passe : adresse e-mail, puis code à 6 chiffres. */
export function SignInPage() {
  const navigate = useNavigate();
  const refresh = useSessionStore((state) => state.refresh);
  const [params] = useSearchParams();
  const [step, setStep] = useState<'email' | 'code'>('email');
  // L'e-mail « Votre atelier est prêt » amène ici avec l'adresse invitée déjà saisie.
  const [email, setEmail] = useState(() => params.get('e') ?? '');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AccountErrorKey | null>(null);
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait((seconds) => seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const supabase = getSupabase();

  const sendCode = async () => {
    const address = email.trim();
    if (!EMAIL.test(address)) return setError('email_invalid');
    if (!supabase) return;
    setBusy(true);
    setError(null);
    const { error: failure } = await supabase.auth.signInWithOtp({ email: address, options: { shouldCreateUser: true } });
    setBusy(false);
    // Inscription fermée : le serveur ne crée un compte que pour une adresse invitée.
    if (failure) return setError(/signup_closed/.test(failure.message) ? 'signup_closed' : failure.status === 429 ? 'rate_limited' : 'send_failed');
    setEmail(address);
    setCode('');
    setWait(RESEND_DELAY_S);
    setStep('code');
  };

  const verify = async () => {
    if (!supabase || code.length !== 6) return;
    setBusy(true);
    setError(null);
    // Un code ne sert qu'une fois : si la session existe déjà (l'API n'avait pas répondu), on ne le rejoue pas.
    const existing = (await supabase.auth.getSession()).data.session;
    if (existing?.user.email !== email) {
      const { error: failure } = await supabase.auth.verifyOtp({ email, token: code, type: 'email' });
      if (failure) {
        setBusy(false);
        return setError('code_invalid');
      }
    }
    try {
      const organizations = await refresh();
      const active = organizations.find((organization) => organization.status === 'active');
      if (active) void recordActivity(active.id, 'sign_in');
      navigate(await routeAfterSignIn(organizations, useSessionStore.getState().admin), { replace: true });
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.code : 'internal');
    } finally {
      setBusy(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void (step === 'email' ? sendCode() : verify());
  };

  if (step === 'code') {
    return (
      <AccountScreen>
        <StepHeader current={1} total={3} onBack={() => setStep('email')} closeTo="/" />
        <form onSubmit={submit} className="flex flex-1 flex-col gap-5 pt-2" noValidate>
          <div className="flex flex-col gap-2">
            <h1 className="sf-title text-[2rem]">
              <span>{T.codeTitle[0]}</span>
              <span>{T.codeTitle[1]}</span>
            </h1>
            <p className="text-sm leading-normal text-[var(--sf-muted)]">
              {T.codeSentTo} <strong className="font-semibold text-[var(--sf-ink)]">{email}</strong>. {T.codeValidity}
            </p>
          </div>
          <CodeField value={code} onChange={setCode} invalid={error === 'code_invalid'} />
          <p role="alert" className="min-h-5 text-sm font-medium text-[var(--sf-signal)]">
            {error ? accountError(error) : ''}
          </p>
          <div className="sf-glass sf-rise flex flex-col gap-1 rounded-3xl px-4 py-3.5" style={{ animationDelay: '0.4s' }}>
            {wait > 0 ? (
              <span className="text-sm font-semibold tabular-nums">{T.resendIn(wait)}</span>
            ) : (
              <button type="button" onClick={() => void sendCode()} className="min-h-11 self-start text-sm font-semibold underline underline-offset-4">
                {T.resend}
              </button>
            )}
            <span className="text-[0.8125rem] text-[var(--sf-muted)]">{T.spamHint}</span>
          </div>
          <div className="flex-1" />
          <PrimaryAction busy={busy} disabled={code.length !== 6}>
            {busy ? T.verifying : T.verify}
          </PrimaryAction>
        </form>
      </AccountScreen>
    );
  }

  return (
    <AccountScreen layout="split" className="pb-3">
      {/* Grand écran : la présentation à gauche, le formulaire dans une carte à droite. */}
      <div className="flex min-h-0 flex-1 flex-col gap-4 lg:min-h-[min(46rem,calc(100dvh-4rem))] lg:gap-5">
      <div className="flex items-start justify-between px-1 text-[0.6875rem] leading-snug text-[var(--sf-soft)] lg:max-w-160 lg:text-[0.8125rem]">
        <span>
          {T.taglineLeft[0]}
          <br />
          {T.taglineLeft[1]}
        </span>
        <span className="text-center">
          {T.taglineCenter[0]}
          <br />
          {T.taglineCenter[1]}
        </span>
        <span>({new Date().getFullYear()})</span>
      </div>
      <h1 className="sf-wordmark -ml-1.5 lg:-ml-2.5 lg:text-[clamp(8rem,15.4vw,13.875rem)]" aria-label="SpaceFit">
        {[...T.brand].map((letter, index) => (
          <span key={index} aria-hidden style={{ animationDelay: `${0.05 * index}s` }}>
            {letter}
          </span>
        ))}
      </h1>

      <div className="relative -mx-5 -mt-2 min-h-72 flex-1 lg:mx-0 lg:mt-0">
        <span aria-hidden className="sf-fade absolute inset-x-10 bottom-[9%] h-9 rounded-full lg:right-[14%] lg:bottom-[3%] lg:left-[26%] lg:h-14 bg-[radial-gradient(closest-side,rgb(0_0_0/0.2),transparent)]" style={{ animationDelay: '0.5s' }} />
        <img src={heroChair} alt="" className="sf-settle absolute -right-12 bottom-0 h-[90%] max-h-96 w-auto max-w-none object-contain lg:right-auto lg:left-[24%] lg:h-full lg:max-h-none" />
        <div className="sf-glass sf-rise absolute left-5 top-6 flex w-44 flex-col gap-2.5 rounded-[1.6rem] p-3.5 lg:left-0 lg:top-8 lg:w-54 lg:p-4" style={{ animationDelay: '0.55s' }}>
          <span className="sf-glass-dark self-start rounded-full px-3.5 py-1.5 text-xs font-medium">{T.heroBadge}</span>
          <span className="text-[1.0625rem] font-semibold leading-tight tracking-tight">{T.heroName}</span>
          <div className="flex items-center justify-between">
            <span className="text-sm text-[var(--sf-soft)]">86 × 82 × 78 cm</span>
            <span aria-hidden className="grid size-8.5 place-items-center rounded-xl bg-white/70">
              <ArrowUpRight size={16} />
            </span>
          </div>
        </div>
        <div className="sf-fade absolute right-7 top-[42%] flex items-center gap-1.5 lg:right-[14%] lg:top-[26%]" style={{ animationDelay: '1.1s' }}>
          <span aria-hidden className="relative size-3">
            <span className="sf-ping absolute inset-0 rounded-full bg-white" />
            <span className="absolute inset-0.5 rounded-full border-2 border-[var(--sf-ink)] bg-white" />
          </span>
          <span className="sf-glass rounded-lg px-2 py-1 text-[0.6875rem] font-medium">{T.heroScale}</span>
        </div>
      </div>
      </div>

      <form onSubmit={submit} className="flex flex-col gap-3 lg:sf-step-card lg:w-full lg:max-w-115 lg:shrink-0 lg:gap-4 lg:rounded-[2.5rem] lg:px-8 lg:pt-9 lg:pb-6" noValidate>
        <div className="hidden flex-col gap-4 pb-2 lg:flex">
          <span className="sf-glass-dark self-start rounded-full px-3.5 py-1.5 text-xs font-medium">{T.step(1, 3)}</span>
          <h2 className="sf-title text-[2.75rem]">
            <span>{T.signInTitle[0]}</span>
            <span>
              {T.signInTitle[1]}
              <span aria-hidden className="sf-star">
                *
              </span>
            </span>
          </h2>
          <p className="text-[0.9375rem] leading-normal text-[var(--sf-soft)]">{T.signInIntro}</p>
        </div>
        {supabase ? null : <p role="alert" className="text-sm font-medium text-[var(--sf-signal)]">{T.notConfigured}</p>}
        <div className="sf-glass sf-rise flex min-h-15 items-center gap-2.5 rounded-full px-2" style={{ animationDelay: '0.4s' }}>
          <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full bg-white/70">
            <Mail size={18} />
          </span>
          <input
            id="sf-email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder={T.emailPlaceholder}
            aria-label={T.emailLabel}
            aria-invalid={error === 'email_invalid'}
            autoComplete="email"
            inputMode="email"
            className="h-11 min-w-0 flex-1 rounded-full bg-transparent pr-3 text-[0.9375rem] placeholder:text-[var(--sf-muted)]"
          />
        </div>
        <p role="alert" className="min-h-5 px-2 text-sm font-medium text-[var(--sf-signal)]">
          {error ? accountError(error) : ''}
        </p>
        <PrimaryAction busy={busy} disabled={!supabase}>
          {busy ? T.sending : T.sendCode}
        </PrimaryAction>
        <Link to="/" className="inline-flex min-h-11 items-center self-center text-[0.8125rem] font-medium underline underline-offset-4">
          {T.tryWithoutAccount}
        </Link>
      </form>
    </AccountScreen>
  );
}
