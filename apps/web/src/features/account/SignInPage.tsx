import { ArrowUpRight, Mail } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import heroChair from '@/features/catalog/thumbnails/fauteuil-coque.webp';
import { ApiRequestError } from './api';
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
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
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
    if (failure) return setError(failure.status === 429 ? 'rate_limited' : 'send_failed');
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
      navigate(await routeAfterSignIn(organizations), { replace: true });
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
            <h1 className="acct-title text-[2rem]">
              <span>{T.codeTitle[0]}</span>
              <span>{T.codeTitle[1]}</span>
            </h1>
            <p className="text-sm leading-normal text-[var(--acct-muted)]">
              {T.codeSentTo} <strong className="font-semibold text-[var(--acct-ink)]">{email}</strong>. {T.codeValidity}
            </p>
          </div>
          <CodeField value={code} onChange={setCode} invalid={error === 'code_invalid'} />
          <p role="alert" className="min-h-5 text-sm font-medium text-[var(--acct-signal)]">
            {error ? accountError(error) : ''}
          </p>
          <div className="acct-glass acct-rise flex flex-col gap-1 rounded-3xl px-4 py-3.5" style={{ animationDelay: '0.4s' }}>
            {wait > 0 ? (
              <span className="text-sm font-semibold tabular-nums">{T.resendIn(wait)}</span>
            ) : (
              <button type="button" onClick={() => void sendCode()} className="min-h-11 self-start text-sm font-semibold underline underline-offset-4">
                {T.resend}
              </button>
            )}
            <span className="text-[0.8125rem] text-[var(--acct-muted)]">{T.spamHint}</span>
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
    <AccountScreen className="pb-3">
      <div className="flex items-start justify-between px-1 text-[0.6875rem] leading-snug text-[var(--acct-soft)]">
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
      <h1 className="acct-wordmark -ml-1.5" aria-label="SpaceFit">
        {[...T.brand].map((letter, index) => (
          <span key={index} aria-hidden style={{ animationDelay: `${0.05 * index}s` }}>
            {letter}
          </span>
        ))}
      </h1>

      <div className="relative -mx-5 -mt-2 min-h-72 flex-1">
        <span aria-hidden className="acct-fade absolute inset-x-10 bottom-[9%] h-9 rounded-full bg-[radial-gradient(closest-side,rgb(0_0_0/0.2),transparent)]" style={{ animationDelay: '0.5s' }} />
        <img src={heroChair} alt="" className="acct-settle absolute -right-12 bottom-0 h-[90%] max-h-96 w-auto max-w-none object-contain" />
        <div className="acct-glass acct-rise absolute left-5 top-6 flex w-44 flex-col gap-2.5 rounded-[1.6rem] p-3.5" style={{ animationDelay: '0.55s' }}>
          <span className="acct-glass-dark self-start rounded-full px-3.5 py-1.5 text-xs font-medium">{T.heroBadge}</span>
          <span className="text-[1.0625rem] font-semibold leading-tight tracking-tight">{T.heroName}</span>
          <div className="flex items-center justify-between">
            <span className="text-sm text-[var(--acct-soft)]">86 × 82 × 78 cm</span>
            <span aria-hidden className="grid size-8.5 place-items-center rounded-xl bg-white/70">
              <ArrowUpRight size={16} />
            </span>
          </div>
        </div>
        <div className="acct-fade absolute right-7 top-[42%] flex items-center gap-1.5" style={{ animationDelay: '1.1s' }}>
          <span aria-hidden className="relative size-3">
            <span className="acct-ping absolute inset-0 rounded-full bg-white" />
            <span className="absolute inset-0.5 rounded-full border-2 border-[var(--acct-ink)] bg-white" />
          </span>
          <span className="acct-glass rounded-lg px-2 py-1 text-[0.6875rem] font-medium">{T.heroScale}</span>
        </div>
      </div>

      <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
        {supabase ? null : <p role="alert" className="text-sm font-medium text-[var(--acct-signal)]">{T.notConfigured}</p>}
        <div className="acct-glass acct-rise flex min-h-15 items-center gap-2.5 rounded-full px-2" style={{ animationDelay: '0.4s' }}>
          <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full bg-white/70">
            <Mail size={18} />
          </span>
          <input
            id="acct-email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder={T.emailPlaceholder}
            aria-label={T.emailLabel}
            aria-invalid={error === 'email_invalid'}
            autoComplete="email"
            inputMode="email"
            className="h-11 min-w-0 flex-1 rounded-full bg-transparent pr-3 text-[0.9375rem] placeholder:text-[var(--acct-muted)]"
          />
        </div>
        <p role="alert" className="min-h-5 px-2 text-sm font-medium text-[var(--acct-signal)]">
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
